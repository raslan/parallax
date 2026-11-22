"""Find the ``.MOV`` clip that belongs to an iPhone Live Photo.

A clip is paired only when it is provable: same folder, same stem (case-insensitive), a
``.mov`` extension, and the identical ``ContentIdentifier`` in the photo (``Apple:``) and the
clip (``Keys:``). Anything less and the clip is simply absent from the result. Never raises.

Blocking: call via a threadpool.
"""

import json
import os
from collections.abc import Sequence
from dataclasses import dataclass

from app.services.exiftool_run import arg, run
from app.services.image_scanner import SUPPORTED_EXTENSIONS

CLIP_EXTENSION = ".mov"


@dataclass(frozen=True)
class ClipInfo:
    path: str
    size: int
    #: Another photo with the same stem carries the same identifier, so the clip is still in use.
    shared: bool


_arg = arg
_run = run


CHUNK = 200


def _read_ids(groups: list[list[str]]) -> dict[str, str]:
    """``{path: ContentIdentifier}`` for the paths exiftool found one in.

    ``groups`` holds, per (folder, stem), everything the pairing decision needs: the photo(s),
    their same-stem siblings and the clip. Groups are packed whole into chunks of about
    ``CHUNK`` paths (a group is never split; one bigger than ``CHUNK`` gets a chunk of its
    own), one exiftool process and timeout each, so a big selection cannot hit the timeout or
    the argv limit as a whole. A chunk that fails loses all of its groups, never part of one.
    """
    ids: dict[str, str] = {}
    chunk: list[str] = []
    for group in groups:
        if chunk and len(chunk) + len(group) > CHUNK:
            ids.update(_read_chunk(chunk))
            chunk = []
        chunk.extend(group)
    if chunk:
        ids.update(_read_chunk(chunk))
    return ids


def _read_chunk(paths: list[str]) -> dict[str, str]:
    out = _run(["exiftool", "-j", "-G1", "-ContentIdentifier", "--", *(_arg(p) for p in paths)])
    if out is None:
        return {}
    by_arg = {_arg(p): p for p in paths}
    ids: dict[str, str] = {}
    try:
        for entry in json.loads(out):
            path = by_arg.get(entry.get("SourceFile", ""))
            for key, value in entry.items():
                if path and key.endswith(":ContentIdentifier") and str(value).strip():
                    ids[path] = str(value).strip()
    except (ValueError, TypeError, AttributeError):
        return {}
    return ids


def find_clips(image_paths: Sequence[str]) -> dict[str, ClipInfo]:
    """The paired clip of each photo that has one, keyed by the photo's path."""
    folders: dict[str, list[str]] = {}
    for path in image_paths:
        folders.setdefault(os.path.dirname(path), []).append(path)

    # photo -> (clip path, same-stem sibling photos)
    candidates: dict[str, tuple[str, list[str]]] = {}
    for folder, photos in folders.items():
        clips: dict[str, str] = {}
        siblings: dict[str, list[str]] = {}
        try:
            with os.scandir(folder or ".") as entries:
                names = sorted(e.name for e in entries if e.is_file())
        except OSError:
            continue
        for name in names:
            stem, ext = os.path.splitext(name)
            ext = ext.lower()
            if ext == CLIP_EXTENSION:
                clips.setdefault(stem.lower(), os.path.join(folder, name))
            elif ext in SUPPORTED_EXTENSIONS:
                siblings.setdefault(stem.lower(), []).append(os.path.join(folder, name))
        for photo in photos:
            stem = os.path.splitext(os.path.basename(photo))[0].lower()
            if stem in clips:
                candidates[photo] = (clips[stem], siblings.get(stem, []))

    if not candidates:
        return {}
    groups: dict[tuple[str, str], set[str]] = {}
    for photo, (clip, siblings) in candidates.items():
        key = (os.path.dirname(photo), os.path.splitext(os.path.basename(photo))[0].lower())
        groups.setdefault(key, set()).update((photo, clip, *siblings))
    ids = _read_ids([sorted(paths) for _, paths in sorted(groups.items())])

    result: dict[str, ClipInfo] = {}
    for photo, (clip, siblings) in candidates.items():
        ident = ids.get(photo)
        if ident is None or ids.get(clip) != ident:
            continue
        try:
            size = os.stat(clip).st_size
        except OSError:
            continue
        shared = any(s != photo and ids.get(s) == ident for s in siblings)
        result[photo] = ClipInfo(path=clip, size=size, shared=shared)
    return result


def find_clip(image_path: str) -> ClipInfo | None:
    return find_clips([image_path]).get(image_path)
