"""Get-or-create thumbnail mechanism shared by the video library (``scanner``), the
image library (``image_scanner``) and Organize (``organize_files``).

It also owns the disk-cache trimming (``evict``, ``start_sweep_if_due``) used by Organize and
Observatory, whose caches are named by hash and so can only be trimmed by age and size.

Each caller keeps its own paths, keying and generator (video's id-keyed jpg with
its stale-file pre-delete, image's temp + ``os.replace``, Organize's sha1 stems); this
module owns only the cache steps and the concurrency caps they share.
"""

import contextlib
import os
import re
import threading
import time
from collections.abc import Callable
from contextlib import AbstractContextManager
from dataclasses import dataclass, field

# Caps how many thumbnail generations run at once. A grid page renders a screenful
# of cards on mount, each firing its own request, and the post-scan warm-up jobs
# can queue thousands of files at once; without a cap every one spawns ffmpeg /
# a Pillow decode concurrently. Half the cores (not cores-1): leaving only one
# core free still let a big warm-up saturate the host and starve the API/event loop.
THUMBNAIL_GEN_LIMIT = max(1, (os.cpu_count() or 4) // 2)

# One pool for video frames (ffmpeg) and one for image resizes (Pillow), each
# THUMBNAIL_GEN_LIMIT wide. The library pages and the warm-up jobs use them, and
# Organize's thumbnails go through the same pool as their kind.
VIDEO_THUMB_SEMAPHORE = threading.Semaphore(THUMBNAIL_GEN_LIMIT)
IMAGE_THUMB_SEMAPHORE = threading.Semaphore(THUMBNAIL_GEN_LIMIT)


def get_or_create(
    out_path: str,
    generate: Callable[[], bool],
    *,
    semaphore: threading.Semaphore,
    lock: Callable[[], AbstractContextManager] | None = None,
    failed_path: str | None = None,
    on_hit: Callable[[str], None] | None = None,
) -> str | None:
    """Return ``out_path`` if it exists, else generate it once and return it.

    1. ``out_path`` exists -> return it; ``failed_path`` exists -> None (no retry).
       ``on_hit`` is called with whichever of the two was found.
    2. Under ``lock()`` (a factory for the per-key lock, called only on a miss, so
       two requests for the same missing thumbnail don't both run the generator)
       re-check both.
    3. Under ``semaphore`` call ``generate()``; it must leave a complete file at
       ``out_path`` and return True, or return False.
    4. On False write an empty ``failed_path`` marker (when given) and return None;
       without a marker path the next call simply tries again.

    Exceptions from ``generate`` propagate (callers that want "None on error"
    catch inside their generator).
    """
    if os.path.exists(out_path):
        if on_hit:
            on_hit(out_path)
        return out_path
    if failed_path and os.path.exists(failed_path):
        if on_hit:
            on_hit(failed_path)
        return None
    with lock() if lock is not None else contextlib.nullcontext():
        # Another thread may have just finished (or failed) this exact thumbnail.
        if os.path.exists(out_path):
            return out_path
        if failed_path and os.path.exists(failed_path):
            return None
        with semaphore:
            ok = generate()
        if ok:
            return out_path
        if failed_path:
            os.makedirs(os.path.dirname(failed_path), exist_ok=True)
            open(failed_path, "a").close()
        return None


# ── cache trimming ───────────────────────────────────────────────────────────

MAX_AGE = 30 * 86400  # unused (mtime untouched) this long -> evicted
MAX_BYTES = 500 * 1024 * 1024
EVICT_INTERVAL = 6 * 3600  # lazy sweep at most this often
TOUCH_AFTER = 86400  # refresh a hit's mtime at most once a day
TMP_GRACE = 3600  # in-flight ".tmp." files younger than this are never evicted


def touch_if_stale(path: str) -> None:
    """Mark a cache hit as used so age eviction keeps it (throttled to one write a day)."""
    with contextlib.suppress(OSError):
        if time.time() - os.stat(path).st_mtime > TOUCH_AFTER:
            os.utime(path)


def expire_failed(failed: str, ttl: float) -> None:
    """Forget a ``.failed`` marker older than ``ttl`` seconds, so a later try can succeed."""
    with contextlib.suppress(OSError):
        if time.time() - os.path.getmtime(failed) > ttl:
            os.remove(failed)


def evict(
    directory: str,
    pattern: re.Pattern[str],
    *,
    max_age: float = MAX_AGE,
    max_bytes: int = MAX_BYTES,
    max_files: int | None = None,
    now: float | None = None,
) -> int:
    """Delete cache entries older than ``max_age`` (by mtime), then the oldest until the cache is
    under ``max_bytes`` and holds at most ``max_files``. Only regular files whose whole name
    matches ``pattern``, directly inside ``directory`` (no recursion, no symlinks). Never raises.
    Returns the number removed."""
    now = time.time() if now is None else now
    entries: list[tuple[float, int, str]] = []
    try:
        with os.scandir(directory) as it:
            for e in it:
                try:
                    if not pattern.fullmatch(e.name) or not e.is_file(follow_symlinks=False):
                        continue
                    st = e.stat(follow_symlinks=False)
                except OSError:
                    continue
                if (".tmp." in e.name or ".frame." in e.name) and now - st.st_mtime < TMP_GRACE:
                    continue  # a generation still writing it; os.replace() would race
                entries.append((st.st_mtime, st.st_size, e.path))
    except OSError:
        return 0
    entries.sort()
    total = sum(size for _, size, _ in entries)
    removed = 0
    for mtime, size, path in entries:
        fits = total <= max_bytes and (max_files is None or len(entries) - removed <= max_files)
        if now - mtime <= max_age and fits:
            break  # sorted oldest first: everything after is newer and fits
        try:
            os.remove(path)
        except OSError:
            continue
        removed += 1
        total -= size
    return removed


@dataclass
class SweepState:
    """When a cache was last swept; one per cache directory."""

    last: float = 0.0
    lock: threading.Lock = field(default_factory=threading.Lock)


def start_sweep_if_due(
    state: SweepState,
    directory: str,
    pattern: re.Pattern[str],
    *,
    max_age: float = MAX_AGE,
    max_bytes: int = MAX_BYTES,
    now: float | None = None,
) -> bool:
    """Start a background ``evict`` unless one was started in the last ``EVICT_INTERVAL``.
    Never blocks the caller (called on thumbnail requests and at the end of a scan)."""
    now = time.time() if now is None else now
    with state.lock:
        if now - state.last < EVICT_INTERVAL:
            return False
        state.last = now

    def sweep() -> None:
        with contextlib.suppress(Exception):
            evict(directory, pattern, max_age=max_age, max_bytes=max_bytes)

    threading.Thread(target=sweep, daemon=True).start()
    return True
