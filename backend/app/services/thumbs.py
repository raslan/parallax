"""The one thumbnail pipeline of the library: Parallax's Files pages and Observatory read and
write the same WebP files, named by the file's id.

A thumbnail is made the first time something asks for it, or ahead of time by the background
warm-up (`thumb_warm`), never inside a scan. It lives only as long as the file's row: every place
that forgets a row calls `drop`. A file that changed on disk gets a new one (the cached copy is
older than the source).
"""

import contextlib
import importlib
import os
import re
import threading
from typing import Literal

from PIL import Image, ImageOps

from app.config import DATA_DIR
from app.services.thumbnail_common import (
    IMAGE_THUMB_SEMAPHORE,
    VIDEO_THUMB_SEMAPHORE,
    expire_failed,
    get_or_create,
)

importlib.import_module("app.services.image_formats")  # registers HEIC/HEIF/AVIF with Pillow

Kind = Literal["video", "image"]

ROOT = os.path.join(DATA_DIR, "thumbs")
SIZES = (240, 480, 960)  # longest edge in px
DEFAULT_SIZE = 480
FAILED_TTL = 86400  # a `.failed` marker older than this is ignored, so a later fix can recover
_NAME = re.compile(r"(\d+)\.(\d+)\.webp(\.failed)?")
_TEMP = re.compile(r"\d+\.\d+\.webp\.\d+\.(tmp\.webp|frame\.jpg)")
_LOCKS = [threading.Lock() for _ in range(64)]


def folder(kind: Kind) -> str:
    return os.path.join(ROOT, kind)


def path_of(kind: Kind, file_id: int, size: int = DEFAULT_SIZE) -> str:
    return os.path.join(folder(kind), f"{file_id}.{size}.webp")


def render_image(src: str, out: str, size: int) -> bool:
    """Resize `src` to fit `size` px (EXIF orientation applied) and save it as WebP at `out`."""
    try:
        with Image.open(src) as raw:
            if hasattr(raw, "n_frames"):
                raw.seek(0)
            img = (ImageOps.exif_transpose(raw) or raw).convert("RGB")
            img.thumbnail((size, size), Image.Resampling.LANCZOS)
            img.save(out, "WEBP", quality=80)
        return True
    except (OSError, ValueError, EOFError, SyntaxError, Image.DecompressionBombError):
        return False


def _generate(kind: Kind, source: str, out: str, size: int) -> bool:
    from app.services.scanner import grab_frame

    os.makedirs(os.path.dirname(out), exist_ok=True)
    tid = threading.get_ident()
    tmp = f"{out}.{tid}.tmp.webp"
    frame = f"{out}.{tid}.frame.jpg"
    try:
        if kind == "video":
            if not grab_frame(source, frame, width=size) or not os.path.exists(frame):
                return False
            ok = render_image(frame, tmp, size)
        else:
            ok = render_image(source, tmp, size)
        if ok and os.path.exists(tmp):
            os.replace(tmp, out)
            return True
        return False
    except (OSError, ValueError):
        return False
    finally:
        for leftover in (tmp, frame):
            with contextlib.suppress(OSError):
                os.remove(leftover)


def get(kind: Kind, file_id: int, source: str, size: int = DEFAULT_SIZE) -> str | None:
    """The cached WebP of a library file, made now when missing or older than the file; None
    when it cannot be decoded (a marker then stops retries for a day). Blocking."""
    out = path_of(kind, file_id, size)
    failed = f"{out}.failed"
    with contextlib.suppress(OSError):
        # Compress, Toolbox and Restore copy the old modified time onto the new bytes, so the
        # change time (always the moment of the write) counts too.
        changed = os.stat(source)
        if os.path.getmtime(out) < max(changed.st_mtime, changed.st_ctime):
            os.remove(out)  # the file changed since: make it again
    expire_failed(failed, FAILED_TTL)
    try:
        return get_or_create(
            out,
            lambda: _generate(kind, source, out, size),
            semaphore=VIDEO_THUMB_SEMAPHORE if kind == "video" else IMAGE_THUMB_SEMAPHORE,
            lock=lambda: _LOCKS[(file_id * 31 + size) % len(_LOCKS)],
            failed_path=failed,
        )
    except OSError:
        return None


def drop(kind: Kind, file_id: int) -> None:
    """Delete every size of a file's thumbnail, and its failure marker."""
    for size in SIZES:
        for suffix in ("", ".failed"):
            with contextlib.suppress(FileNotFoundError):
                os.remove(path_of(kind, file_id, size) + suffix)


def forget_failure(kind: Kind, file_id: int) -> None:
    """A file's bytes changed: let the next request try again."""
    for size in SIZES:
        with contextlib.suppress(FileNotFoundError):
            os.remove(path_of(kind, file_id, size) + ".failed")


def present(kind: Kind) -> set[int]:
    """The ids that have a thumbnail at the default size now."""
    try:
        return {
            int(m[1])
            for name in os.listdir(folder(kind))
            if (m := _NAME.fullmatch(name)) and not m[3] and int(m[2]) == DEFAULT_SIZE
        }
    except OSError:
        return set()


def recently_failed(kind: Kind) -> set[int]:
    """The ids whose thumbnail could not be made within the last day (a `.failed` marker; an older
    one is deleted here, so a later try can succeed)."""
    found: set[int] = set()
    try:
        names = os.listdir(folder(kind))
    except OSError:
        return found
    for name in names:
        m = _NAME.fullmatch(name)
        if m and m[3]:
            marker = os.path.join(folder(kind), name)
            expire_failed(marker, FAILED_TTL)
            if os.path.exists(marker):
                found.add(int(m[1]))
    return found


def sweep_orphans(kind: Kind, live_ids: set[int]) -> int:
    """Delete thumbnails (and leftover temp files) of ids not in `live_ids`; returns how many."""
    removed = 0
    try:
        names = os.listdir(folder(kind))
    except OSError:
        return 0
    for name in names:
        match = _NAME.fullmatch(name)
        if match is None and not _TEMP.fullmatch(name):
            continue  # not ours
        if match and int(match[1]) in live_ids:
            continue
        with contextlib.suppress(OSError):
            os.remove(os.path.join(folder(kind), name))
            removed += 1
    return removed


def clear_all() -> int:
    """Delete every thumbnail. Returns how many files went. They are made again when viewed."""
    removed = 0
    kinds: tuple[Kind, ...] = ("video", "image")
    for kind in kinds:
        try:
            names = os.listdir(folder(kind))
        except OSError:
            continue
        for name in names:
            with contextlib.suppress(OSError):
                os.remove(os.path.join(folder(kind), name))
                removed += 1
    return removed
