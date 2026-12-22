"""Plan moving everything in one folder into another, like a file manager: nothing is compared or
removed, and a taken name gets ` (n)`."""

import os
import re
import unicodedata
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from app.services.audio_scanner import AUDIO_EXTENSIONS
from app.services.image_scanner import SUPPORTED_EXTENSIONS
from app.services.scanner import VIDEO_EXTENSIONS

_MEDIA = frozenset(VIDEO_EXTENSIONS | SUPPORTED_EXTENSIONS | AUDIO_EXTENSIONS)
_ARTWORK = ("-thumb", "-poster", "-fanart")
_IGNORE_FILES = frozenset({".ignore", ".plexignore"})

# Names that move under one suffix, each with the length of its stem: the suffix goes after it.
Group = list[tuple[str, int]]


class OverlappingMerge(ValueError):
    """A place the merge would write to is also one it moves from."""


@dataclass(frozen=True)
class MergePlan:
    moves: list[tuple[str, str]]  # (source file or symlink, destination), absolute
    renamed: int  # moves whose name changed
    copies: bool  # any move crosses a mount boundary
    folders: dict[str, str]  # every source directory -> its destination, the top one included
    fresh: frozenset[str]  # destination directories that do not exist yet


def _nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text)


def _key(stem: str) -> str:
    # Case-blind because Live Photo pairing is.
    return _nfc(stem).casefold()


def _is_media(name: str) -> bool:
    return os.path.splitext(name)[1].lower() in _MEDIA


def _media_stem_length(name: str, stems: set[str]) -> int:
    """A media file is its own stem, unless it is the artwork of another one."""
    stem = os.path.splitext(name)[0]
    for form in _ARTWORK:
        if stem.lower().endswith(form) and _key(stem[: -len(form)]) in stems:
            return len(stem) - len(form)
    return len(stem)


def _sidecar_stem_length(name: str, stems: set[str]) -> int | None:
    """Length of the longest media stem that `name` is `S.*` or `S-thumb.*` (and so on) of."""
    for cut in range(len(name) - 1, 0, -1):
        rest = name[cut:].lower()
        if (rest.startswith(".") or rest.startswith(tuple(f"{a}." for a in _ARTWORK))) and _key(
            name[:cut]
        ) in stems:
            return cut
    return None


def _groups(names: list[str]) -> list[Group]:
    media = [n for n in names if _is_media(n)]
    own = {_key(os.path.splitext(n)[0]) for n in media}
    cuts = {n: _media_stem_length(n, own) for n in media}
    stems = {_key(n[:cut]) for n, cut in cuts.items()}
    grouped: dict[tuple[str, int], Group] = {}
    alone: list[Group] = []
    for name in names:
        cut = cuts.get(name) or _sidecar_stem_length(name, stems)
        if cut is None:
            alone.append([(name, len(os.path.splitext(name)[0]))])
            continue
        # NFC and NFD twins cannot share a group: no suffix would ever tell them apart.
        twin = 0
        while any(_nfc(n) == _nfc(name) for n, _ in grouped.get((_key(name[:cut]), twin), [])):
            twin += 1
        grouped.setdefault((_key(name[:cut]), twin), []).append((name, cut))
    return [*grouped.values(), *alone]


def _place(group: Group, taken: set[str], reserved: set[str]) -> list[tuple[str, str]]:
    """(name, new name) for a group, under the first suffix that is free for all of it."""
    names = [name for name, _ in group]
    new, n = names, 0
    unavailable = taken
    while any(_nfc(name) in unavailable for name in new):
        n += 1
        new = [f"{name[:cut]} ({n}){name[cut:]}" for name, cut in group]
        unavailable = taken | reserved
    taken.update(map(_nfc, new))
    return list(zip(names, new, strict=True))


def _listing(path: str) -> dict[str, bool]:
    """{name: is a real directory} of a destination directory, empty when it does not exist."""
    try:
        with os.scandir(path) as entries:
            return {e.name: e.is_dir(follow_symlinks=False) for e in entries}
    except FileNotFoundError:
        return {}


def _matching_dirs(dirs: Iterable[str], there: dict[str, bool]) -> dict[str, str]:
    """{source directory: existing destination directory it merges into}, exact spelling first."""
    free = {name for name, is_dir in there.items() if is_dir}
    found = {name: name for name in dirs if name in free}
    free -= set(found)
    spelled = {_nfc(name): name for name in sorted(free)}
    for name in dirs:
        if name not in found and (match := spelled.pop(_nfc(name), None)):
            found[name] = match
    return found


def _plan_directory(
    target: str, dirs: list[str], links: list[str], files: list[str]
) -> tuple[dict[str, str], list[tuple[str, str]]]:
    """({source directory: new name}, [(file or link, new name)]) for one directory."""
    there = _listing(target)
    files = [f for f in files if not (f in _IGNORE_FILES and f in there)]
    merged = _matching_dirs(dirs, there)
    taken = set(map(_nfc, there))
    reserved = set(map(_nfc, [*dirs, *links, *files]))
    whole = [[(name, len(name))] for name in dirs if name not in merged]
    new_dirs = dict(merged)
    for group in whole:
        new_dirs.update(_place(group, taken, reserved))
    moved: list[tuple[str, str]] = []
    for group in [[(name, len(name))] for name in links] + _groups(files):
        moved += _place(group, taken, reserved)
    return new_dirs, moved


def _raise(error: OSError) -> None:
    raise error


def _mount_points(table: str = "/proc/self/mountinfo") -> list[str]:
    with open(table, encoding="utf-8", errors="surrogateescape") as fh:
        return [
            re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), line.split()[4]) for line in fh
        ]


def _mount_of(path: str, mounts: set[str]) -> str:
    while path not in mounts and path != os.path.dirname(path):
        path = os.path.dirname(path)
    return path


def _crosses(moves: list[tuple[str, str]], mounts: Iterable[str]) -> bool:
    points = set(mounts)
    real: dict[str, str] = {}

    def mount(path: str) -> str:
        parent, name = os.path.split(path)
        if parent not in real:
            real[parent] = os.path.realpath(parent)
        return _mount_of(os.path.join(real[parent], name), points)

    return any(mount(old) != mount(new) for old, new in moves)


def _check_overlap(moves: list[tuple[str, str]], folders: dict[str, str]) -> None:
    sources = {_nfc(path) for path in [*folders, *(old for old, _ in moves)]}
    for target in [*folders.values(), *(new for _, new in moves)]:
        if _nfc(target) in sources:
            raise OverlappingMerge(target)


def plan_merge(src: str, dest: str, mounts: Sequence[str] | None = None) -> MergePlan:
    src, dest = os.path.normpath(src), os.path.normpath(dest)
    folders = {src: dest}
    moves: list[tuple[str, str]] = []
    for path, dirs, files in os.walk(src, onerror=_raise, followlinks=False):
        dirs.sort()
        links = [d for d in dirs if os.path.islink(os.path.join(path, d))]
        target = folders[path]
        new_dirs, moved = _plan_directory(
            target, [d for d in dirs if d not in links], links, sorted(files)
        )
        for name, new in new_dirs.items():
            folders[os.path.join(path, name)] = os.path.join(target, new)
        moves += [(os.path.join(path, old), os.path.join(target, new)) for old, new in moved]
    _check_overlap(moves, folders)
    return MergePlan(
        moves=moves,
        renamed=sum(os.path.basename(old) != os.path.basename(new) for old, new in moves),
        copies=_crosses(moves, _mount_points() if mounts is None else mounts),
        folders=folders,
        fresh=frozenset(d for d in folders.values() if not os.path.isdir(d)),
    )
