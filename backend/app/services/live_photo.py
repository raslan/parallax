"""Find the ``.MOV`` clip that belongs to an iPhone Live Photo.

A clip is paired only when it is provable: same folder, same stem (case-insensitive), a
``.mov`` extension, and the identical ``ContentIdentifier`` in the photo (``Apple:``) and the
clip (``Keys:``). Anything less and the clip is simply absent from the result. Never raises.

Blocking: call via a threadpool.
"""

import json
import logging
import os
import subprocess
from collections.abc import Sequence
from dataclasses import dataclass

from app.services.image_scanner import SUPPORTED_EXTENSIONS

logger = logging.getLogger(__name__)

CLIP_EXTENSION = ".mov"

_TIMEOUT_S = 20


@dataclass(frozen=True)
class ClipInfo:
    path: str
    size: int
    #: Another photo with the same stem carries the same identifier, so the clip is still in use.
    shared: bool


def _arg(path: str) -> str:
    """A path safe to hand to a tool as an argument (never read as an option)."""
    return path if path.startswith("/") else f"./{path}"


def _run(cmd: list[str]) -> str | None:
    try:
        done = subprocess.run(cmd, capture_output=True, text=True, timeout=_TIMEOUT_S, check=False)
    except (OSError, subprocess.SubprocessError):
        logger.warning("%s could not run", cmd[0])
        return None
    # exiftool exits 1 for a warning it still printed JSON for; only no output is failure.
    return done.stdout if done.stdout.strip() else None


def _read_ids(paths: list[str]) -> dict[str, str]:
    """``{path: ContentIdentifier}`` for the paths exiftool found one in, from ONE process."""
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
    to_read: set[str] = set()
    for photo, (clip, siblings) in candidates.items():
        to_read.update((photo, clip, *siblings))
    ids = _read_ids(sorted(to_read))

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
