"""File listing and safe deletion for the Organize page.

Plain sync, blocking functions (the routers are sync ``def``s, so FastAPI runs
them in its threadpool). Because
``resolve_inside`` follows the final symlink, every delete also inspects the
*unresolved* path and refuses symlinks outright.
"""

import contextlib
import errno
import hashlib
import json
import os
import re
import shutil
import stat
import threading
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

from app.config import DATA_DIR
from app.services import (  # noqa: F401  (image_formats registers HEIC/HEIF with Pillow)
    audio_scanner,
    image_formats,
    image_scanner,
    organize_scan,
    scanner,
    stats,
)
from app.services.common import file_version
from app.services.image_exif import read_exif
from app.services.observatory_data import letting_go
from app.services.organize_scan import Counts
from app.services.sandbox_common import (
    DeleteFailed,
    FolderNotEmpty,
    InvalidPath,
    SandboxError,
    is_hidden,
    kind_of,
    resolve_inside,
)
from app.services.scanner import grab_frame
from app.services.thumbnail_common import (
    IMAGE_THUMB_SEMAPHORE,
    MAX_AGE,
    MAX_BYTES,
    VIDEO_THUMB_SEMAPHORE,
    SweepState,
    evict,
    get_or_create,
    start_sweep_if_due,
    touch_if_stale,
)

THUMB_DIR = os.path.join(DATA_DIR, "organize-thumbnails")

_LOCK_STRIPES = [threading.Lock() for _ in range(64)]


class LRUCache:
    def __init__(self, capacity: int) -> None:
        self._cap = capacity
        self._data: OrderedDict = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key):
        with self._lock:
            if key not in self._data:
                return None
            self._data.move_to_end(key)
            return self._data[key]

    def put(self, key, value) -> None:
        with self._lock:
            self._data[key] = value
            self._data.move_to_end(key)
            while len(self._data) > self._cap:
                self._data.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._data.clear()


_details_cache = LRUCache(2000)
_probe_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="organize-probe")


def clear_details_cache() -> None:
    _details_cache.clear()


def _media_details(path: str, kind: str) -> dict | None:
    """Video/audio details from the library scanners' own probe mappers, so an Organize
    value means what the same column means on Files/Cleanup (e.g. bitrate = stream
    bit_rate, else the container's). Audio goes through the scanner's dead-mount
    wall-clock guard. None when ffprobe fails or the file vanishes mid-probe."""
    try:
        if kind == "video":
            m = scanner.probe_metadata(path)
            width, height, bitrate = m["file_width"], m["file_height"], m["video_bitrate"]
        else:
            m = audio_scanner.probe_audio_metadata_guarded(path)
            width, height, bitrate = None, None, m["bitrate"]
    # OSError: the mapper's own stat/getmtime (the file went away). ValueError/TypeError:
    # a malformed ffprobe value the mapper can't convert; must not 500 the whole batch.
    except (OSError, ValueError, TypeError):
        return None
    if not m["probe_ok"]:
        return None
    details = {
        "duration": m["duration"],
        "width": width,
        "height": height,
        "codec": m["codec_name"],
        "bitrate": bitrate,
        "date": m["file_date"],
    }
    if kind == "video":
        details["fps"] = m["file_fps"]
        details["audio_tracks"] = json.loads(m["audio_tracks"])
        details["subtitle_langs"] = [s["language"] for s in json.loads(m["subtitle_tracks"])]
    else:
        details["channels"] = m["channels"]
        details["sample_rate"] = m["sample_rate"]
    return details


def _image_details(path: str) -> dict | None:
    """Displayed width/height + format from the image header only (no pixel decode).

    EXIF orientations 5–8 (rotated 90/270) swap width and height, so orientation
    filters see the image the way a viewer shows it. Corrupt files and
    decompression bombs come back None, never raised.
    """
    # No warnings.catch_warnings() here: it swaps process-global state and is not
    # thread-safe on the probe pool. A bomb *warning* is only logged; the
    # DecompressionBombError (> 2x the limit) is caught below.
    try:
        with Image.open(path) as im:
            width, height, _ = image_formats.displayed_size(im)
            fmt = im.format
            exif = read_exif(im)
    except Exception:
        return None
    return {
        "duration": None,
        "width": width,
        "height": height,
        "codec": fmt.lower() if fmt else None,
        "bitrate": None,
        "date": exif.date,
        "camera": exif.camera,
    }


def _details_one(path: str) -> dict | None:
    path = _strip_trailing_seps(path)
    name = os.path.basename(path)
    kind = kind_of(name)
    if kind == "other" or is_hidden(name):
        return None
    try:
        st = os.lstat(path)
    except OSError:
        return None
    if not stat.S_ISREG(st.st_mode):  # also rejects symlinks
        return None
    # ctime too: an audio-track edit can keep the size, and the old mtime is copied onto it
    key = (path, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
    hit = _details_cache.get(key)
    if hit is not None:
        return hit
    if kind == "image":
        result = _image_details(path)
    else:
        result = _media_details(path, kind)
    if result is not None and kind == "video":
        # From the stat taken before the probe, so a change in between reads as a change.
        result["version"] = file_version(st)
    if result is not None:  # failures are not cached (may be transient)
        _details_cache.put(key, result)
    return result


def get_details(paths: list[str]) -> dict[str, dict | None]:
    """Details per path: ffprobe for video/audio, Pillow header for images
    (kind ``other`` and failures -> None).

    Callers must have sandboxed ``paths`` already. Blocking: call via a threadpool.
    """
    unique = list(dict.fromkeys(paths))
    return dict(zip(unique, _probe_pool.map(_details_one, unique), strict=True))


def list_files(folder: str) -> list[dict]:
    """Direct, non-hidden, regular, non-symlink files of ``folder`` (live scandir)."""
    out: list[dict] = []
    with os.scandir(folder) as it:
        for entry in it:
            if is_hidden(entry.name):
                continue
            try:
                if entry.is_symlink() or not entry.is_file(follow_symlinks=False):
                    continue
                st = entry.stat(follow_symlinks=False)
            except OSError:
                continue
            out.append(
                {
                    "name": entry.name,
                    "path": os.path.join(folder, entry.name),
                    "kind": kind_of(entry.name),
                    "size": st.st_size,
                    "mtime": st.st_mtime,
                }
            )
    out.sort(key=lambda f: f["name"].casefold())
    return out


def _strip_trailing_seps(path: str) -> str:
    """``ln/`` follows a symlink in lstat/islink; drop trailing separators first."""
    return path.rstrip(os.sep) or path


def _delete_one(root: str, path: str) -> tuple[str, Counts]:
    """Delete one regular file; returns (parent folder, counts). Raises ValueError on refusal.

    Note: a parent directory swapped for a symlink between the checks and the
    remove is a tiny TOCTOU window we accept (single-owner tool).
    """
    path = _strip_trailing_seps(path)
    try:
        real = resolve_inside(root, path)
    except SandboxError as e:
        raise ValueError(str(e)) from e
    if is_hidden(os.path.basename(path)):
        raise ValueError("Hidden files are not managed here")
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        raise ValueError("File no longer exists") from None
    if stat.S_ISLNK(st.st_mode):
        raise ValueError("Symbolic links are not deleted")
    if not stat.S_ISREG(st.st_mode):
        raise ValueError("Not a regular file")
    if real == os.path.realpath(root):
        raise ValueError("Not a regular file")
    with letting_go(real):
        os.remove(real)
    return os.path.dirname(real), organize_scan.file_counts(os.path.basename(real), st.st_size)


@organize_scan.changing()
def delete_files(root: str, paths: list[str]) -> dict:
    deleted: list[str] = []
    failed: list[dict] = []
    per_folder: dict[str, Counts] = {}
    removed: dict[str, list[int]] = {}
    for path in dict.fromkeys(paths):
        try:
            folder, counts = _delete_one(root, path)
        except ValueError as e:
            failed.append({"path": path, "error": str(e) or "Invalid path"})
            continue
        except OSError as e:
            failed.append({"path": path, "error": e.strerror or "Could not delete"})
            continue
        deleted.append(path)
        per_folder.setdefault(folder, Counts()).add(counts)
        tally = removed.setdefault(kind_of(os.path.basename(_strip_trailing_seps(path))), [0, 0])
        tally[0] += 1
        tally[1] += counts.bytes  # lstat size taken just before the unlink
    # Home dashboard parity with the other delete paths: one file-agnostic event per
    # media kind (no paths, names or root). Folder deletes are deliberately not counted.
    for media, (files, size) in removed.items():
        stats.record_removal(media, files, size)
    empty: list[str] = []
    for folder, counts in per_folder.items():
        organize_scan.apply_deleted_files(folder, counts)
        if folder == os.path.realpath(root):
            continue  # the root is never offered for deletion
        try:
            if not os.listdir(folder):
                empty.append(folder)
        except OSError:
            pass
    return {"deleted": deleted, "failed": failed, "empty_folders": empty}


_MAX_NAME_BYTES = 255


def _validate_name(name: str, noun: str = "folder") -> str:
    """A single, visible path component: no separators, NUL, ``.``/``..`` or leading dot."""
    name = name.strip()
    if (
        not name
        or "/" in name
        or "\\" in name
        or "\x00" in name
        or name in (".", "..")
        or is_hidden(name)
    ):
        raise InvalidPath(f"Invalid {noun} name")
    if len(name.encode("utf-8", "surrogateescape")) > _MAX_NAME_BYTES:
        raise InvalidPath(f"{noun.capitalize()} name is too long")
    return name


def _unique_target(dest: str, filename: str) -> str:
    """``dest/filename``, or ``dest/stem (1).ext``, ``(2)``… when that name is taken.
    Moving never overwrites."""
    target = os.path.join(dest, filename)
    if not os.path.lexists(target):
        return target
    stem, ext = os.path.splitext(filename)
    n = 1
    while os.path.lexists(target := os.path.join(dest, f"{stem} ({n}){ext}")):
        n += 1
    return target


def _move_one(root: str, folder: str, dest: str, path: str) -> int:
    """Move one regular file from ``folder`` into ``dest``; returns its size.
    Raises ValueError on refusal (same rules as ``_delete_one``)."""
    path = _strip_trailing_seps(path)
    try:
        real = resolve_inside(root, path)
    except SandboxError as e:
        raise ValueError(str(e)) from e
    if is_hidden(os.path.basename(path)):
        raise ValueError("Hidden files are not managed here")
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        raise ValueError("File no longer exists") from None
    if stat.S_ISLNK(st.st_mode):
        raise ValueError("Symbolic links are not moved")
    if not stat.S_ISREG(st.st_mode):
        raise ValueError("Not a regular file")
    if os.path.dirname(real) != folder:
        raise ValueError("Not in the open folder")
    os.makedirs(dest, exist_ok=True)  # only once a file is known to move
    shutil.move(real, _unique_target(dest, os.path.basename(real)))
    return st.st_size


@organize_scan.changing()
def move_to_subfolder(root: str, folder: str, paths: list[str], name: str) -> dict:
    """Move ``paths`` (direct files of ``folder``) into ``folder/name``, creating it.

    An existing folder of that name is reused; a taken file name inside it gets a
    `` (1)``, `` (2)``… suffix, so nothing is ever overwritten. Per-path refusals come
    back in ``failed``; the folder is only created once a file is known to move.
    """
    name = _validate_name(name)
    real_folder = _open_folder(root, folder)
    dest = os.path.join(real_folder, name)
    if os.path.islink(dest) or (os.path.lexists(dest) and not os.path.isdir(dest)):
        raise InvalidPath("A file with that name already exists")
    moved, failed, counts = _move_all(root, real_folder, dest, paths)
    if moved:
        organize_scan.apply_moved_to_subfolder(real_folder, name, counts)
    return {"folder": dest, "moved": moved, "failed": failed}


@organize_scan.changing()
def move_to_folder(root: str, folder: str, paths: list[str], destination: str) -> dict:
    """Move ``paths`` (direct files of ``folder``) into the existing folder ``destination``
    anywhere inside the root. Same collision rule as ``move_to_subfolder``."""
    real_folder = _open_folder(root, folder)
    destination = _strip_trailing_seps(destination)
    if os.path.islink(destination):
        raise InvalidPath("Symbolic links are not managed here")
    dest = resolve_inside(root, destination)
    if not os.path.isdir(dest):
        raise InvalidPath("Not a folder")
    if dest == real_folder:
        raise InvalidPath("The files are already in that folder")
    moved, failed, counts = _move_all(root, real_folder, dest, paths)
    if moved:
        organize_scan.apply_moved_between(real_folder, dest, counts)
    return {"folder": dest, "moved": moved, "failed": failed}


def _open_folder(root: str, folder: str) -> str:
    """The sandboxed real path of the open folder (a non-symlink directory)."""
    folder = _strip_trailing_seps(folder)
    if os.path.islink(folder):
        raise InvalidPath("Symbolic links are not managed here")
    real_folder = resolve_inside(root, folder)
    if not os.path.isdir(real_folder):
        raise InvalidPath("Not a folder")
    return real_folder


def _move_all(
    root: str, folder: str, dest: str, paths: list[str]
) -> tuple[list[str], list[dict], Counts]:
    moved: list[str] = []
    failed: list[dict] = []
    counts = organize_scan.Counts()
    for path in dict.fromkeys(paths):
        try:
            size = _move_one(root, folder, dest, path)
        except ValueError as e:
            failed.append({"path": path, "error": str(e) or "Invalid path"})
            continue
        except OSError as e:
            failed.append({"path": path, "error": e.strerror or "Could not move"})
            continue
        moved.append(path)
        counts.add(organize_scan.file_counts(os.path.basename(_strip_trailing_seps(path)), size))
    return moved, failed, counts


def _rename_one(root: str, folder: str, path: str, new_name: str) -> str:
    """Rename one regular file of ``folder`` in place; returns its new path.
    Raises ValueError on refusal. Never overwrites."""
    path = _strip_trailing_seps(path)
    try:
        new_name = _validate_name(new_name, "file")
        real = resolve_inside(root, path)
    except SandboxError as e:
        raise ValueError(str(e)) from e
    if is_hidden(os.path.basename(path)):
        raise ValueError("Hidden files are not managed here")
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        raise ValueError("File no longer exists") from None
    if stat.S_ISLNK(st.st_mode):
        raise ValueError("Symbolic links are not renamed")
    if not stat.S_ISREG(st.st_mode):
        raise ValueError("Not a regular file")
    if os.path.dirname(real) != folder:
        raise ValueError("Not in the open folder")
    target = os.path.join(folder, new_name)
    if os.path.basename(real) == new_name:
        raise ValueError("Name is unchanged")
    if os.path.lexists(target):
        raise ValueError("A file with that name already exists")
    os.rename(real, target)
    return target


@organize_scan.changing()
def rename_files(root: str, folder: str, items: list[tuple[str, str]]) -> dict:
    """Rename direct files of ``folder``: ``items`` are ``(path, new_name)`` pairs.

    Nothing is ever overwritten: a taken name fails just that item. Per-item refusals
    come back in ``failed``."""
    real_folder = _open_folder(root, folder)
    renamed: list[dict] = []
    failed: list[dict] = []
    seen: set[str] = set()
    for path, new_name in items:
        if path in seen:
            continue
        seen.add(path)
        try:
            new_path = _rename_one(root, real_folder, path, new_name)
        except ValueError as e:
            failed.append({"path": path, "error": str(e) or "Invalid name"})
            continue
        except OSError as e:
            failed.append({"path": path, "error": e.strerror or "Could not rename"})
            continue
        renamed.append({"path": path, "new_path": new_path})
        old_kind, new_kind = kind_of(os.path.basename(path)), kind_of(os.path.basename(new_path))
        if old_kind != new_kind:
            size = os.lstat(new_path).st_size
            organize_scan.apply_recounted_file(
                real_folder,
                organize_scan.file_counts(os.path.basename(path), size),
                organize_scan.file_counts(os.path.basename(new_path), size),
            )
    return {"renamed": renamed, "failed": failed}


@organize_scan.changing()
def rename_folder(root: str, path: str, new_name: str) -> str:
    """Rename a folder in place (never the root, never a symlink); returns its new path."""
    new_name = _validate_name(new_name)
    path = _strip_trailing_seps(path)
    if os.path.islink(path):
        raise InvalidPath("Symbolic links are not renamed")
    real = resolve_inside(root, path)
    if real == os.path.realpath(root):
        raise InvalidPath("The root folder cannot be renamed")
    if not os.path.isdir(real):
        raise InvalidPath("Not a folder")
    if os.path.basename(real) == new_name:
        raise InvalidPath("Name is unchanged")
    target = os.path.join(os.path.dirname(real), new_name)
    if os.path.lexists(target):
        raise InvalidPath("A file or folder with that name already exists")
    try:
        os.rename(real, target)
    except OSError as e:
        raise InvalidPath(f"Could not rename: {e.strerror or e}") from e
    organize_scan.apply_renamed_folder(real, new_name)
    return target


@organize_scan.changing()
def delete_folder(root: str, path: str, only_if_empty: bool = False) -> None:
    """Recursively delete a folder inside ``root`` (never the root, never a symlink).

    ``only_if_empty`` uses ``os.rmdir`` instead, so a folder that gained an
    entry since it was offered as empty is kept (``FolderNotEmpty``).
    """
    path = _strip_trailing_seps(path)
    if os.path.islink(path):  # islink() is False for a NUL path; resolve_inside refuses it
        raise InvalidPath("Symbolic links are not deleted")
    real = resolve_inside(root, path)
    if real == os.path.realpath(root):
        raise InvalidPath("The root folder cannot be deleted")
    if not os.path.isdir(real):
        raise InvalidPath("Not a folder")
    if only_if_empty:
        try:
            os.rmdir(real)
        except OSError as e:
            if e.errno in (errno.ENOTEMPTY, errno.EEXIST):
                raise FolderNotEmpty("Folder is no longer empty") from e
            raise DeleteFailed(f"Could not delete folder: {e.strerror or e}") from e
        organize_scan.remove_folder(real)
        return
    try:
        with letting_go(real):
            shutil.rmtree(real)
    except OSError as e:
        organize_scan.invalidate()  # partial delete: the cache can no longer be trusted
        raise DeleteFailed(f"Could not delete folder: {e.strerror or e}") from e
    organize_scan.remove_folder(real)


def servable_file(path: str) -> bool:
    """True for a non-hidden regular file reached without a final symlink."""
    path = _strip_trailing_seps(path)
    if is_hidden(os.path.basename(path)):
        return False
    try:
        return stat.S_ISREG(os.lstat(path).st_mode)
    except OSError:
        return False


def thumbnail_for(path: str) -> str | None:
    """Cached JPEG thumbnail for a video or image (None for audio/other/failures).

    Cache key = sha1(path|size|mtime_ns), so an edited file gets a fresh one.
    Blocking (ffmpeg/Pillow): call via a threadpool.
    """
    path = _strip_trailing_seps(path)
    kind = kind_of(os.path.basename(path))
    if kind not in ("video", "image") or not servable_file(path):
        return None
    try:
        st = os.lstat(path)
    except OSError:
        return None
    maybe_evict_thumbnails()
    key = hashlib.sha1(
        f"{path}|{st.st_size}|{st.st_mtime_ns}".encode("utf-8", "surrogateescape"),
        usedforsecurity=False,
    )
    stem = os.path.join(THUMB_DIR, key.hexdigest())
    out = f"{stem}.jpg"

    def generate() -> bool:
        os.makedirs(THUMB_DIR, exist_ok=True)
        tmp = f"{stem}.{threading.get_ident()}.tmp.jpg"  # name matched by eviction
        try:
            if kind == "image":
                image_scanner.generate_thumbnail(path, tmp)
                ok = os.path.exists(tmp)
            else:
                ok = grab_frame(path, tmp) and os.path.exists(tmp)
            if ok:
                os.replace(tmp, out)
            return ok
        except Exception:
            return False
        finally:
            with contextlib.suppress(OSError):
                os.remove(tmp)

    try:
        return get_or_create(
            out,
            generate,
            semaphore=IMAGE_THUMB_SEMAPHORE if kind == "image" else VIDEO_THUMB_SEMAPHORE,
            lock=lambda: _LOCK_STRIPES[int(key.hexdigest(), 16) % len(_LOCK_STRIPES)],
            failed_path=f"{out}.failed",
            on_hit=touch_if_stale,
        )
    except OSError:  # e.g. the .failed marker could not be written: just no thumbnail
        return None


# Only our own cache entries: sha1.jpg, sha1.jpg.failed, sha1.<tid>.tmp.jpg
_THUMB_NAME = re.compile(r"[0-9a-f]{40}(\.\d+\.tmp)?\.jpg(\.failed)?")
_sweep = SweepState()


def evict_thumbnails(
    directory: str | None = None,
    *,
    max_age: float = MAX_AGE,
    max_bytes: int = MAX_BYTES,
    now: float | None = None,
) -> int:
    """Trim Organize's thumbnail cache by age and size (see ``thumbnail_common.evict``)."""
    return evict(directory or THUMB_DIR, _THUMB_NAME, max_age=max_age, max_bytes=max_bytes, now=now)


def clear_thumbnail_cache() -> int:
    """Drop every cache entry (the per-session wipe done at startup). Same guards as
    ``evict_thumbnails`` — only cache-named regular files; never raises."""
    with contextlib.suppress(Exception):
        return evict_thumbnails(max_age=0, max_bytes=0)
    return 0


def maybe_evict_thumbnails(now: float | None = None) -> bool:
    """Start a background sweep unless one ran in the last ``EVICT_INTERVAL``. Never blocks
    the caller (called on thumbnail requests)."""
    return start_sweep_if_due(_sweep, THUMB_DIR, _THUMB_NAME, now=now)
