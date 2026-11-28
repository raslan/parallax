"""Observatory's file, thumbnail and stream serving: read-only, and only for what the catalogue
lists. A requested path is a catalogue key; it is looked up in `obs_entry` (the allow-list), turned
into its on-disk name (`disk_rel or rel_path`) and re-validated against the root at serve time,
so a changed or tampered catalogue still cannot reach outside the folder, a symlink or a hidden
entry. The observatory session is closed before any filesystem or ffmpeg work.
"""

import contextlib
import functools
import hashlib
import io
import os
import re
import stat
import threading
import time
from dataclasses import dataclass

from PIL import Image, ImageOps
from sqlalchemy.orm import Session

from app.config import DATA_DIR
from app.models.observatory import ObsEntry
from app.services import image_formats  # noqa: F401  (registers HEIC/HEIF/AVIF with Pillow)
from app.services.media_serve_common import convert_to_mp3, is_native_audio
from app.services.observatory_roots import CatalogueError, find_root
from app.services.observatory_user_data import normalize_rel
from app.services.sandbox_common import InvalidPath, PathNotFound, resolve_inside
from app.services.scanner import grab_frame
from app.services.thumbnail_common import (
    IMAGE_THUMB_SEMAPHORE,
    VIDEO_THUMB_SEMAPHORE,
    SweepState,
    get_or_create,
    start_sweep_if_due,
    touch_if_stale,
)

# The base cache folders; each library's files live in a folder named by its id under them
# (`observatory_cache.thumb_dir` / `audio_dir`).
THUMB_DIR = os.path.join(DATA_DIR, "observatory-thumbnails")
AUDIO_DIR = os.path.join(DATA_DIR, "observatory-audio")  # MP3 copies of audio browsers cannot play
AUDIO_MAX_BYTES = 2 * 1024**3
# Only our own cache entries: sha1.webp, sha1.<tid>.tmp.webp, sha1.<tid>.frame.jpg, sha1.mp3, and
# their .failed markers. A thumbnail pattern and an audio pattern, never one sweeping both.
THUMB_NAME = re.compile(r"[0-9a-f]{40}(\.\d+\.(tmp\.webp|frame\.jpg)|\.webp)(\.failed)?")
AUDIO_NAME = re.compile(r"[0-9a-f]{40}(\.\d+\.tmp)?\.mp3(\.failed)?")
# Trimming is per library folder, so each library has its own throttle.
_thumb_sweeps: dict[int, SweepState] = {}
_audio_sweeps: dict[int, SweepState] = {}
_AUDIO_SEMAPHORE = threading.Semaphore(2)
THUMB_SIZES = (240, 480, 960)  # longest edge in px
DEFAULT_SIZE = 480
FAILED_TTL = 86400  # a `.failed` marker older than this is ignored, so a later fix can recover
MEDIA_KINDS = ("image", "video", "audio")

_LOCKS = [threading.Lock() for _ in range(64)]
# A conversion holds its lock for minutes; sharing the thumbnails' stripes would stall them.
_AUDIO_LOCKS = [threading.Lock() for _ in range(16)]

# Content types come from the extension, never from sniffing the bytes.
MIME_TYPES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".avif": "image/avif",
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".mkv": "video/x-matroska",
    ".avi": "video/x-msvideo",
    ".wmv": "video/x-ms-wmv",
    ".flv": "video/x-flv",
    ".mpg": "video/mpeg",
    ".mpeg": "video/mpeg",
    ".ts": "video/mp2t",
    ".m2ts": "video/mp2t",
    ".mts": "video/mp2t",
    ".vob": "video/mpeg",
    ".3gp": "video/3gpp",
    ".ogv": "video/ogg",
    ".rmvb": "application/vnd.rn-realmedia-vbr",
    ".divx": "video/x-msvideo",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".m4b": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".opus": "audio/ogg",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".wma": "audio/x-ms-wma",
    ".aiff": "audio/aiff",
    ".aif": "audio/aiff",
    ".alac": "audio/mp4",
}


class NotServable(CatalogueError):
    status = 404


class NotMedia(CatalogueError):
    status = 415


class BadSize(CatalogueError):
    status = 400


@dataclass
class Served:
    root_id: int
    rel: str
    kind: str
    real: str
    size: int
    mtime_ns: int


def resolve(db: Session, root: int | None, path: str) -> Served:
    """The catalogued file at `path` under `root`, validated on disk. Closes `db`.

    400 for a malformed path (`..`, NUL, backslash) or a refused one (hidden, symlink), 403 for a
    path that resolves outside the root, 404 for an unknown, missing-flagged or vanished file.
    """
    rel = normalize_rel(path)
    obs_root = find_root(db, root)
    entry = db.get(ObsEntry, (obs_root.id, rel)) if obs_root is not None and rel else None
    if obs_root is None or entry is None or entry.missing:
        db.close()
        raise NotServable("That file is not in Observatory")
    root_id, root_path, kind = obs_root.id, obs_root.path, entry.kind
    disk_rel = entry.disk_rel or entry.rel_path
    db.close()
    if kind not in MEDIA_KINDS:
        raise NotMedia("Not a media file")
    joined = os.path.join(root_path, disk_rel)
    try:
        real = resolve_inside(root_path, joined)
    except PathNotFound:
        raise NotServable("That file is no longer there") from None
    if real != os.path.normpath(joined):
        raise InvalidPath("Symbolic links are not served")
    try:
        st = os.lstat(real)
    except OSError:
        raise NotServable("That file is no longer there") from None
    if not stat.S_ISREG(st.st_mode):
        raise NotServable("That file is no longer there")
    return Served(root_id, rel, kind, real, st.st_size, st.st_mtime_ns)


def streamable(db: Session, root: int | None, path: str) -> str:
    served = resolve(db, root, path)
    if served.kind != "video":
        raise NotMedia("Not a video file")
    return served.real


def check_size(size: int) -> int:
    if size not in THUMB_SIZES:
        raise BadSize("Size must be one of " + ", ".join(str(s) for s in THUMB_SIZES))
    return size


def cache_key(root_id: int, rel: str, size: int, mtime_ns: int) -> str:
    raw = f"{root_id}|{rel}|{size}|{mtime_ns}".encode("utf-8", "surrogateescape")
    return hashlib.sha1(raw).hexdigest()


@functools.cache
def _placeholder() -> bytes:
    """A small neutral grey PNG, the same bytes every time."""
    buf = io.BytesIO()
    Image.new("RGB", (240, 240), (128, 128, 128)).save(buf, "PNG")
    return buf.getvalue()


def placeholder() -> bytes:
    return _placeholder()


def _render_image(src: str, out: str, size: int) -> bool:
    """Resize `src` to fit `size` px (EXIF orientation applied) and save it as WebP at `out`."""
    try:
        with Image.open(src) as raw:
            if hasattr(raw, "n_frames"):
                raw.seek(0)
            img = (ImageOps.exif_transpose(raw) or raw).convert("RGB")
            img.thumbnail((size, size), Image.LANCZOS)
            img.save(out, "WEBP", quality=80)
        return True
    except Exception:
        return False


def thumbnail(served: Served, size: int) -> tuple[bytes, str] | None:
    """(WebP bytes, etag) for an image or video, or None when the file cannot be decoded (a
    `.failed` marker is then written and the caller serves the placeholder). Blocking."""
    made = thumbnail_file(served, size)
    if made is None:
        return None
    path, key = made
    try:
        with open(path, "rb") as fh:
            return fh.read(), f'"{key}"'
    except OSError:
        return None


def thumbnail_file(served: Served, size: int) -> tuple[str, str] | None:
    """(cached WebP path, cache key) for an image or video, generating it when missing; None
    when it cannot be decoded. The one place thumbnails are made. Blocking."""
    if served.kind == "audio":
        raise NotServable("Audio has no thumbnail; the UI draws a waveform instead")
    from app.services.observatory_cache import thumb_dir

    key = cache_key(served.root_id, served.rel, size, served.mtime_ns)
    folder = thumb_dir(served.root_id)
    out = os.path.join(folder, f"{key}.webp")
    failed = f"{out}.failed"
    _expire_failed(failed)
    start_sweep_if_due(_thumb_sweeps.setdefault(served.root_id, SweepState()), folder, THUMB_NAME)

    def generate() -> bool:
        os.makedirs(folder, exist_ok=True)
        tid = threading.get_ident()
        tmp = os.path.join(folder, f"{key}.{tid}.tmp.webp")
        frame = os.path.join(folder, f"{key}.{tid}.frame.jpg")
        try:
            if served.kind == "video":
                if not grab_frame(served.real, frame, width=size) or not os.path.exists(frame):
                    return False
                ok = _render_image(frame, tmp, size)
            else:
                ok = _render_image(served.real, tmp, size)
            if ok and os.path.exists(tmp):
                os.replace(tmp, out)
                return True
            return False
        except Exception:
            return False
        finally:
            for leftover in (tmp, frame):
                with contextlib.suppress(OSError):
                    os.remove(leftover)

    try:
        path = get_or_create(
            out,
            generate,
            semaphore=VIDEO_THUMB_SEMAPHORE if served.kind == "video" else IMAGE_THUMB_SEMAPHORE,
            lock=lambda: _LOCKS[int(key, 16) % len(_LOCKS)],
            failed_path=failed,
            on_hit=touch_if_stale,
        )
        return None if path is None else (path, key)
    except OSError:
        return None


def _expire_failed(failed: str) -> None:
    """Forget a `.failed` marker older than FAILED_TTL, so a later fix can recover."""
    with contextlib.suppress(OSError):
        if time.time() - os.path.getmtime(failed) > FAILED_TTL:
            os.remove(failed)


def needs_audio_conversion(served: Served) -> bool:
    """True for audio whose format browsers cannot play (WMA, AIFF, ALAC, ...)."""
    return served.kind == "audio" and not is_native_audio(served.real)


def audio_mp3_file(served: Served) -> str | None:
    """Path of an MP3 copy of a non-native audio file, converting it first when missing; None
    when ffmpeg cannot convert it. A copy is a normal file, so the player can seek in it. The
    first request for a long recording waits for the whole conversion. Blocking."""
    from app.services.observatory_cache import audio_dir

    key = cache_key(served.root_id, served.rel, served.size, served.mtime_ns)
    folder = audio_dir(served.root_id)
    out = os.path.join(folder, f"{key}.mp3")
    failed = f"{out}.failed"
    _expire_failed(failed)
    start_sweep_if_due(
        _audio_sweeps.setdefault(served.root_id, SweepState()),
        folder,
        AUDIO_NAME,
        max_bytes=AUDIO_MAX_BYTES,
    )

    def generate() -> bool:
        os.makedirs(folder, exist_ok=True)
        tmp = os.path.join(folder, f"{key}.{threading.get_ident()}.tmp.mp3")
        if not convert_to_mp3(served.real, tmp):
            return False
        os.replace(tmp, out)
        return True

    try:
        for _ in range(2):  # a sweep may remove the copy between "made" and "opened": make it again
            path = get_or_create(
                out,
                generate,
                semaphore=_AUDIO_SEMAPHORE,
                lock=lambda: _AUDIO_LOCKS[int(key, 16) % len(_AUDIO_LOCKS)],  # not the thumbnails'
                failed_path=failed,
                on_hit=touch_if_stale,
            )
            if path is None or os.path.exists(path):
                return path
        return None
    except OSError:
        return None
