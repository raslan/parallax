"""Merge one folder into another, like a file manager: nothing is compared or removed, and a
taken name gets ` (n)`. The plan and the disk steps; `folder_ops` keeps the records."""

import contextlib
import errno
import logging
import os
import re
import shutil
import unicodedata
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from functools import partial

from app.services.audio_scanner import AUDIO_EXTENSIONS
from app.services.common import is_ignored_dir
from app.services.file_props import copy_props
from app.services.image_scanner import SUPPORTED_EXTENSIONS
from app.services.scanner import VIDEO_EXTENSIONS

logger = logging.getLogger(__name__)

# What puts a disk step back, newest last.
Undo = list[Callable[[], object]]

_MEDIA = frozenset(VIDEO_EXTENSIONS | SUPPORTED_EXTENSIONS | AUDIO_EXTENSIONS)
_ARTWORK = ("-thumb", "-poster", "-fanart")
_IGNORE_FILES = frozenset({".ignore", ".plexignore"})
_NAME_MAX = 255  # bytes
_LONGEST_REST = 200  # a longer "extension" is trimmed along with the stem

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
    # `moves` again, as units that stay together: a media file with its sidecars or Live pair.
    groups: list[list[tuple[str, str]]]


def _nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text)


def _key(name: str) -> str:
    # Case-blind: on a case-insensitive mount, rename would silently replace the other file.
    return _nfc(name).casefold()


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
        if cut is None or not _trimmable(name, cut):
            stem = len(os.path.splitext(name)[0])
            alone.append([(name, stem if _trimmable(name, stem) else len(name))])
            continue
        # Twins in case or Unicode form cannot share a group: no suffix would tell them apart.
        twin = 0
        while any(_key(n) == _key(name) for n, _ in grouped.get((_key(name[:cut]), twin), [])):
            twin += 1
        grouped.setdefault((_key(name[:cut]), twin), []).append((name, cut))
    return [*grouped.values(), *alone]


def _size(name: str) -> int:
    return len(os.fsencode(name))


def _trimmable(name: str, cut: int) -> bool:
    """True when what follows the stem leaves room for a suffix and some of the stem."""
    return _size(name[cut:]) <= _LONGEST_REST


def _suffixed(group: Group, suffix: str) -> tuple[list[str], list[str]]:
    """(new names, their stems), the stems trimmed alike so every name fits."""
    room = _NAME_MAX - _size(suffix) - max(_size(name[cut:]) for name, cut in group)
    new, stems = [], []
    for name, cut in group:
        stem = name[:cut]
        while _size(stem) > room:
            stem = stem[:-1]
        stems.append(stem + suffix)
        new.append(stem + suffix + name[cut:])
    return new, stems


def _stem_used(stem: str, used: set[str]) -> bool:
    prefixes = tuple(f"{_key(stem)}{form}." for form in ("", *_ARTWORK))
    return any(name.startswith(prefixes) for name in used)


def _place(group: Group, taken: set[str], reserved: set[str]) -> list[tuple[str, str]]:
    """(name, new name) for a group, under the first suffix that is free for all of it."""
    names = [name for name, _ in group]
    new, n = names, 0
    if any(_key(name) in taken for name in names):
        unavailable = taken | reserved
        media = any(map(_is_media, names))
        free = False
        while not free:
            n += 1
            new, stems = _suffixed(group, f" ({n})")
            free = not any(_key(name) in unavailable for name in new)
            if free and media:
                free = not any(_stem_used(stem, unavailable) for stem in stems)
    taken.update(map(_key, new))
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
) -> tuple[dict[str, str], list[list[tuple[str, str]]]]:
    """({source directory: new name}, [[(file or link, new name)] per group]) for one directory."""
    there = _listing(target)
    files = [f for f in files if not (f in _IGNORE_FILES and f in there)]
    merged = _matching_dirs(dirs, there)
    taken = set(map(_key, there))
    reserved = set(map(_key, [*dirs, *links, *files]))
    whole = [[(name, len(name))] for name in dirs if name not in merged]
    new_dirs = dict(merged)
    for group in whole:
        new_dirs.update(_place(group, taken, reserved))
    alone = [[(name, len(name))] for name in links]
    return new_dirs, [_place(group, taken, reserved) for group in alone + _groups(files)]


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
    groups: list[list[tuple[str, str]]] = []
    for path, dirs, files in os.walk(src, onerror=_raise, followlinks=False):
        dirs.sort()
        links = [d for d in dirs if os.path.islink(os.path.join(path, d))]
        target = folders[path]
        new_dirs, moved = _plan_directory(
            target, [d for d in dirs if d not in links], links, sorted(files)
        )
        for name, new in new_dirs.items():
            folders[os.path.join(path, name)] = os.path.join(target, new)
        groups += [
            [(os.path.join(path, old), os.path.join(target, new)) for old, new in group]
            for group in moved
        ]
    moves = [move for group in groups for move in group]
    _check_overlap(moves, folders)
    return MergePlan(
        moves=moves,
        renamed=sum(os.path.basename(old) != os.path.basename(new) for old, new in moves),
        copies=_crosses(moves, _mount_points() if mounts is None else mounts),
        folders=folders,
        fresh=frozenset(d for d in folders.values() if not os.path.isdir(d)),
        groups=groups,
    )


def list_folders(root: str) -> list[str]:
    """Every folder below `root`, relative to it; hidden, excluded and linked ones left out."""
    found: list[str] = []
    for path, dirs, _files in os.walk(root, followlinks=False):
        dirs[:] = sorted(
            d for d in dirs if not is_ignored_dir(d) and not os.path.islink(os.path.join(path, d))
        )
        found += [os.path.relpath(os.path.join(path, d), root) for d in dirs]
    return sorted(found)


def _check_free(path: str) -> None:
    """A rename replaces what is there without a word, so ask right before each one."""
    if os.path.lexists(path):
        name = os.path.basename(path)
        raise FileExistsError(errno.EEXIST, f"{name} already exists in the destination")


def make_dirs(path: str, undo: Undo) -> None:
    if os.path.isdir(path):
        return
    make_dirs(os.path.dirname(path), undo)
    os.mkdir(path)
    undo.append(partial(os.rmdir, path))


def _rename_to_free(old: str, new: str) -> None:
    _check_free(new)
    os.rename(old, new)


def move_file(old: str, new: str, undo: Undo) -> None:
    make_dirs(os.path.dirname(new), undo)
    _rename_to_free(old, new)
    undo.append(partial(_rename_to_free, new, old))


def copy_file(old: str, new: str, temp_name: str) -> None:
    """Copy a file or link to `new`, which only ever holds a whole one. `old` stays."""
    make_dirs(os.path.dirname(new), [])
    _check_free(new)
    temp = os.path.join(os.path.dirname(new), temp_name)
    try:
        if os.path.islink(old):
            os.symlink(os.readlink(old), temp)
        else:
            shutil.copyfile(old, temp)
            if os.path.getsize(temp) != os.path.getsize(old):
                raise OSError(errno.EIO, f"The copy of {os.path.basename(old)} does not match")
            # Opened first: the copied permissions may forbid it.
            with open(temp, "rb") as fh:
                copy_props(old, temp)
                os.fsync(fh.fileno())
        _rename_to_free(temp, new)
    finally:
        with contextlib.suppress(OSError):
            os.remove(temp)


def remove_copies(paths: Iterable[str]) -> None:
    for path in paths:
        try:
            os.remove(path)
        except OSError:
            logger.warning("Could not remove the copy %s", path, exc_info=True)


def _stamp(path: str) -> tuple[int, int]:
    st = os.lstat(path)
    return st.st_size, st.st_mtime_ns


def _changed(path: str, stamp: tuple[int, int]) -> bool:
    try:
        return _stamp(path) != stamp
    except FileNotFoundError:
        return False


def copy_group(group: list[tuple[str, str]], temp_name: str) -> dict[str, tuple[int, int]]:
    """Copy a whole group or none of it; returns each source's (size, mtime) from before."""
    placed: list[str] = []
    stamps = {}
    try:
        # Media first, the reverse of removal: a stop never leaves a sidecar on its own.
        for old, new in sorted(group, key=lambda move: _holds_others(move[0]), reverse=True):
            stamps[old] = _stamp(old)
            copy_file(old, new, temp_name)
            placed.append(new)
    except BaseException:
        remove_copies(placed)
        raise
    return stamps


def _sync_dir(path: str) -> None:
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    except OSError as e:
        if e.errno not in (errno.EINVAL, errno.ENOTSUP):  # some network mounts cannot
            raise
    finally:
        os.close(fd)


def sync_dirs(paths: Iterable[str], top: str) -> None:
    """Flush the entries of every directory from each of `paths` up to `top`."""
    found: set[str] = set()
    for path in paths:
        folder = os.path.dirname(path)
        while folder not in found:
            found.add(folder)
            if folder in (top, os.path.dirname(folder)):
                break
            folder = os.path.dirname(folder)
    for folder in sorted(found):
        _sync_dir(folder)


def _holds_others(path: str) -> bool:
    stem = os.path.splitext(path)[0].lower()
    return _is_media(path) and not stem.endswith(_ARTWORK)


def remove_originals(
    groups: Iterable[list[tuple[str, str]]], stamps: dict[str, tuple[int, int]]
) -> list[str]:
    """Delete the copied sources. A group with a source changed since its copy stays whole;
    returns the changed ones."""
    kept: list[str] = []
    for group in groups:
        # Sidecars first: one left without its media would later join another of the same name.
        olds = sorted((old for old, _ in group), key=_holds_others)
        if changed := [old for old in olds if _changed(old, stamps[old])]:
            kept += changed
            continue
        for old in olds:
            with contextlib.suppress(FileNotFoundError):
                os.remove(old)
    return kept


def temp_name(job_id: int) -> str:
    """What a copy is written as; scans and the watcher ignore the marker."""
    return f".transcoding-merge-{job_id}"


def remove_temps(root: str, name: str) -> None:
    for path, dirs, files in os.walk(root, followlinks=False):
        if name in files or name in dirs:  # a copied link to a folder is listed as one
            remove_copies([os.path.join(path, name)])


def _write(path: str, content: bytes) -> None:
    with open(path, "wb") as fh:
        fh.write(content)


def _remove_if_empty(old: str, new: str, undo: Undo) -> bool:
    """`rmdir` a source folder holding nothing but ignore files the destination has its own of."""
    removed: Undo = []
    try:
        names = os.listdir(old)
        if not all(n in _IGNORE_FILES and os.path.isfile(os.path.join(new, n)) for n in names):
            return False
        for name in names:
            path = os.path.join(old, name)
            with open(path, "rb") as fh:
                content = fh.read()
            os.remove(path)
            removed.append(partial(_write, path, content))
        os.rmdir(old)
    except OSError:
        logger.warning("Could not remove the emptied folder %s", old, exc_info=True)
        for restore in reversed(removed):
            restore()
        return False
    undo += [*removed, partial(os.mkdir, old)]
    return True


def remove_emptied(folders: dict[str, str], complete: bool, undo: Undo) -> dict[str, str]:
    """Remove the emptied source folders, deepest first; returns those gone, as in `folders`.
    A `complete` merge also makes the destination of an empty one; a partial one leaves it."""
    removed: dict[str, str] = {}
    for old in sorted(folders, key=len, reverse=True):
        new = folders[old]
        if complete:
            make_dirs(new, undo)
        if os.path.isdir(new) and _remove_if_empty(old, new, undo):
            removed[old] = new
    return removed
