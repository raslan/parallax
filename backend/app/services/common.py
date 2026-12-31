import asyncio
import contextlib
import os
import re
import shutil
import tempfile
import threading
from collections import Counter
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from typing import Protocol

from app.config import SCRATCH_DIR

# Folders inside a library that scans and the watcher never index. `_quarantine` is where an older
# version parked images; nothing writes it now, but what is in it stays out of the library.
EXCLUDED_DIRS: tuple[str, ...] = ("_originals", "_quarantine")

# The event loop keeps only a weak reference to a task, so a fire-and-forget task nobody holds can
# be garbage-collected while it runs.
_background_tasks: set[asyncio.Task] = set()


def spawn(coro) -> asyncio.Task:
    """`asyncio.create_task` for fire-and-forget work: keeps a reference until the task is done."""
    task = asyncio.create_task(coro)
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)
    return task


def is_ignored_media_name(name: str) -> bool:
    """True for filenames that a library walk must never pick up as media.

    Dotfiles and in-progress encode temps (`.compressing*` / `.transcoding*`).
    Mirrors `fs_watcher._Handler._is_relevant` — that filter only guards live
    watcher events, so the scanner / reconcile disk walks need the same check or
    a half-written temp file gets inserted as a real row.
    """
    return name.startswith(".") or ".compressing" in name or ".transcoding" in name


def is_text_name(name: str) -> bool:
    """False for a name whose bytes are not UTF-8: no JSON answer can carry it."""
    try:
        name.encode()
    except UnicodeEncodeError:
        return False
    return True


def is_folder_entry(entry: os.DirEntry[str]) -> bool:
    """A folder, or a link to one; False for a link that leads nowhere or to itself."""
    try:
        return entry.is_dir(follow_symlinks=True)
    except OSError:
        return False


def is_ignored_dir(name: str) -> bool:
    """True for a folder name a library walk never enters: `_originals` and hidden `.folders`."""
    return name in EXCLUDED_DIRS or name.startswith(".")


def in_ignored_dir(root: str, path: str) -> bool:
    """True when `path` sits inside a folder the walks skip, counted below the library `root`."""
    rel = os.path.relpath(path, root)
    if rel.startswith(".."):
        return False
    return any(is_ignored_dir(part) for part in rel.split(os.sep)[:-1])


def unchanged_since_scan(row, path: str) -> bool:
    """True when a scanned file still has the size and modified time its row recorded, so a
    rescan can keep its metadata instead of probing it again."""
    try:
        st = os.stat(path)
    except OSError:
        return False
    return row.scanned_at is not None and row.file_mtime == st.st_mtime and row.size == st.st_size


def library_overlap(existing_paths, path: str) -> str | None:
    """The existing library folder that `path` equals, sits inside, or contains — else None.

    Two libraries of one kind that both cover a folder can't both index it: `files.path` (and
    `audio_files.path`, `images.path`) is UNIQUE, so the second scan dies on the constraint and
    the watcher logs the same error on every sweep. Compared on resolved paths, so a trailing
    slash, `.` segments and symlinks to the same folder all count as the same folder.
    """

    def norm(p: str) -> str:
        return os.path.realpath(p).rstrip(os.sep) + os.sep

    candidate = norm(path)
    for existing in existing_paths:
        other = norm(existing)
        if candidate.startswith(other) or other.startswith(candidate):
            return existing
    return None


def mount_points(table: str = "/proc/self/mountinfo") -> list[str]:
    """Every mount, bind mounts of one filesystem included, which `os.path.ismount` misses."""
    with open(table, encoding="utf-8", errors="surrogateescape") as fh:
        return [
            re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), line.split()[4]) for line in fh
        ]


# Held while a job checks that its output name is free and puts the file there, so two jobs
# (`a.avi` and `a.webm` both becoming `a.mkv`) cannot both pass the check.
output_lock = threading.Lock()


def output_name_taken(src: str, dst: str) -> str | None:
    """Why a job must not write `dst` in place of `src`: another file already has that name."""
    if dst == src or not os.path.lexists(dst):
        return None
    # `a.MP3` -> `a.mp3` on a case-insensitive filesystem is the source itself.
    if dst.lower() == src.lower() and os.path.samefile(src, dst):
        return None
    return f"{os.path.basename(dst)} already exists, so nothing was changed"


def file_version(st: os.stat_result) -> str:
    """Changes when a file is rewritten, even at the same size with the old date copied back."""
    return f"{st.st_size}:{st.st_ctime_ns}"


def temp_sibling_path(src: str, ext: str, infix: str) -> str:
    """A short, collision-free temp path for in-progress media output — in
    `SCRATCH_DIR` if that's actually mounted (a fast disk staging area, opt-in
    purely by bind-mounting something there), otherwise next to `src`.

    Deliberately does NOT derive from the source basename: a source name already
    near NAME_MAX (255 bytes) plus an infix overflows and ffmpeg fails with
    "... File name too long". Use a fixed short name keyed by pid + thread id
    instead — one worker thread processes one file at a time, so that's unique
    even when every in-flight file shares one scratch directory.
    `infix` ("compressing" / "transcoding") keeps the fs-watcher skipping it.
    """
    directory = SCRATCH_DIR if os.path.isdir(SCRATCH_DIR) else os.path.dirname(src)
    return _temp_path(directory, ext, infix)


def unwritable_folder(src: str) -> str | None:
    """Why a job replacing `src` cannot finish: a folder it writes to refuses a new file. Asked
    before the encode, which would otherwise run to the end and only then fail."""
    folder = os.path.dirname(src)
    originals = os.path.join(folder, "_originals")
    for directory in (SCRATCH_DIR, folder, originals):
        if directory != folder and not os.path.isdir(directory):
            continue
        try:
            with tempfile.NamedTemporaryFile(dir=directory, prefix=".compressing-"):
                pass
        except OSError as exc:
            name = "the scratch folder " if directory == SCRATCH_DIR else ""
            return f"Cannot write to {name}{directory} ({exc.strerror}), so nothing was changed"
    return None


def _temp_path(directory: str, ext: str, infix: str) -> str:
    return os.path.join(directory, f".{infix}-{os.getpid()}-{threading.get_ident()}{ext}")


@contextlib.contextmanager
def staged_beside(tmp: str, dst: str) -> Iterator[str]:
    """The finished temp file `tmp`, brought into `dst`'s folder so that putting it at `dst` is
    one rename. With `SCRATCH_DIR` on another filesystem this is a copy and the step that can
    fail, so do it before anything happens to a file being replaced. A staged file still there
    on exit, a half-copied one included, is removed; scans and the watcher ignore its name."""
    folder = os.path.dirname(dst)
    staged = tmp
    if os.path.dirname(tmp) != folder:
        staged = _temp_path(folder, os.path.splitext(tmp)[1], "compressing")
    try:
        if staged != tmp:
            shutil.move(tmp, staged)
        yield staged
    finally:
        with contextlib.suppress(OSError):
            os.remove(staged)


class MovedAside(Protocol):
    def undo(self) -> None: ...

    def done(self, result_path: str) -> None: ...


def _follow_rename(old: str, new: str) -> None:
    from app.services.observatory_data import follow_rename  # it imports this module

    follow_rename(old, new)


def version_of(path: str) -> str | None:
    """`file_version`, or None for a file that cannot be read."""
    try:
        return file_version(os.stat(path))
    except OSError:
        return None


def replace_source(
    tmp: str,
    src: str,
    dst: str,
    move_aside: Callable[[str], MovedAside] | None,
    version: str | None = None,
) -> str | None:
    """Put the finished temp file `tmp` in `src`'s place, under the name `dst`.

    `move_aside(src)` backs the source up and returns the handle on it; None means the source is
    deleted. `version` is what `version_of(src)` said when the job began to read it. Returns why
    nothing was done when another file has the name or the source is not that version any more
    (restored, or changed by another job), and raises when the swap fails. Either way the source
    is left as it was and no partial file stays."""
    with staged_beside(tmp, dst) as staged, output_lock:
        if taken := output_name_taken(src, dst):
            return taken
        found = file_version(os.stat(src))  # raises: a deleted source is not brought back
        if version is not None and found != version:
            return "The file changed while it was being worked on, so nothing was changed"
        kept = move_aside(src) if move_aside else None
        try:
            os.replace(staged, dst)
        except OSError:
            if kept:
                kept.undo()
            raise
        if kept is None and not os.path.samefile(src, dst):
            try:
                os.remove(src)
            except OSError:
                os.remove(dst)
                raise
    if src != dst:
        _follow_rename(src, dst)
    if kept:
        kept.done(dst)  # hashes the file, so not under the lock
    return None


def now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def log(db, job_id: int, message: str, level: str = "info") -> None:
    from app.models.job import JobLog

    db.add(JobLog(job_id=job_id, message=message, level=level))
    db.commit()


def write_queued_logs(db, job_id: int, notes) -> None:
    """Write the `(level, message)` lines worker threads queued, on the runner's own session."""
    while not notes.empty():
        level, message = notes.get()
        log(db, job_id, message, level)


def failure_message(failures: list[tuple[str, str]]) -> str:
    """`N file(s) failed: name: reason; ...` for a job's `error`, naming the first five."""
    shown = "; ".join(f"{name}: {reason}" for name, reason in failures[:5])
    more = f"; and {len(failures) - 5} more" if len(failures) > 5 else ""
    return f"{len(failures)} file(s) failed: {shown}{more}"


class FileOutcomes:
    """What each file of a bulk job came to: how many finished, a `{path, ok, error}` per file for
    the job's `settings`, and the failures for its `error`. A cancelled file counts as neither."""

    def __init__(self) -> None:
        self.completed = 0
        self.results: list[dict] = []
        self.failures: list[tuple[str, str]] = []

    def record(self, path: str, ok: bool, err: str | None, notes) -> None:
        """Count one file and put its "Done" or "Failed" line on the `notes` queue."""
        name = os.path.basename(path)
        if ok:
            self.completed += 1
            notes.put(("info", f"Done: {name}"))
        elif err != "Cancelled":
            self.failures.append((name, err or "Unknown error"))
            notes.put(("error", f"Failed: {name} — {err}"))
        else:
            return
        self.results.append({"path": path, "ok": ok, "error": None if ok else err})

    @property
    def failed(self) -> int:
        return len(self.failures)

    def message(self) -> str:
        return failure_message(self.failures)


def fail_job(db, job, exc: Exception) -> None:
    """Mark `job` FAILED from an `except` handler.

    Rolls the session back first: the usual cause is a failed flush (e.g. a
    UNIQUE violation), which leaves the session unusable until rolled back —
    committing straight away raises again, the exception escapes the handler,
    and the job is left RUNNING forever.
    """
    from app.models.job import JobStatus

    if job is None:
        return
    db.rollback()
    job.status = JobStatus.FAILED
    job.error = str(exc)[:512]
    job.current_file = None
    job.finished_at = now()
    db.commit()


# One watcher apply at a time, and never while a swap puts a new file in place (see
# `image_replace`, `originals_catalogue`).
apply_lock = threading.Lock()

# Which libraries a scan owns and which the watcher is applying. A scan registers first and then
# waits only for the watcher's apply of its own library, which notices the registration between
# files and stops, so the wait is short however many files the watcher has left.
_scan_state = threading.Condition()
_active_scans: Counter[tuple[str, int]] = Counter()
_applying: set[tuple[str, int]] = set()


WATCHER_WAIT_NOTE = "Waiting for the file watcher to finish importing this library"


def enter_scan_guard(stack: contextlib.ExitStack, db, job, kind: str, library_id: int) -> None:
    """Register `job`'s scan of a library (see `library_scan_active`); while the watcher is busy
    with that library the job says so, where it would otherwise sit at 0 / 0."""

    def note() -> None:
        job.current_file = WATCHER_WAIT_NOTE
        db.commit()

    stack.enter_context(library_scan_active(kind, library_id, on_wait=note))
    if job.current_file == WATCHER_WAIT_NOTE:
        job.current_file = None
        db.commit()


@contextlib.contextmanager
def library_scan_active(kind: str, library_id: int, on_wait: Callable[[], None] | None = None):
    """Mark a library (`kind` = "video" | "image" | "audio") as mid-scan.

    The filesystem watcher's whole-library reconcile inserts rows for every on-disk path it
    doesn't know yet. Run alongside a long scan it inserted the paths the scan hadn't reached, and
    the scan's own INSERT then died on UNIQUE(path). While registered here, the watcher leaves the
    library alone; the scan owns it and the next reconcile after it finishes catches anything that
    arrived meanwhile. Entering waits for a watcher apply of this library already under way, which
    stops at its next file (`scan_active`), so the scan then snapshots the rows the watcher left.
    """
    key = (kind, library_id)
    with _scan_state:
        _active_scans[key] += 1
        blocked = key in _applying
    try:
        if blocked and on_wait:
            on_wait()
        with _scan_state:
            _scan_state.wait_for(lambda: key not in _applying)
        yield
    finally:
        with _scan_state:
            _active_scans[key] -= 1
            if _active_scans[key] <= 0:
                del _active_scans[key]


@contextlib.contextmanager
def watcher_applying(kind: str, library_id: int):
    """The watcher is applying changes to a library; yields False, and does nothing, when a scan
    owns it. The caller stops between files when `scan_active` turns true."""
    key = (kind, library_id)
    with _scan_state:
        free = _active_scans.get(key, 0) == 0
        if free:
            _applying.add(key)
    try:
        yield free
    finally:
        if free:
            with _scan_state:
                _applying.discard(key)
                _scan_state.notify_all()


def scan_active(kind: str, library_id: int) -> bool:
    with _scan_state:
        return _active_scans.get((kind, library_id), 0) > 0


# job_id → True means "please stop at next checkpoint"
_cancel_flags: dict[int, bool] = {}


def request_cancel(job_id: int) -> None:
    _cancel_flags[job_id] = True


def should_cancel(job_id: int) -> bool:
    return _cancel_flags.get(job_id, False)


def clear_cancel(job_id: int) -> None:
    _cancel_flags.pop(job_id, None)


def arm_cancel(job_id: int) -> None:
    """Mark job as cancellable — only if a cancel hasn't already been requested."""
    if not _cancel_flags.get(job_id, False):
        _cancel_flags[job_id] = False


@contextlib.contextmanager
def kill_on_cancel(proc, job_id, interval: float = 0.5):
    """Kill `proc` as soon as a cancel is requested, while the block runs. `job_id` is the job's
    id, or a no-argument callable that says whether to stop (Splice's `is_cancelled`).

    A read loop that checks `should_cancel` only when the child prints a line never notices a
    cancel while the child is silent (a stuck encoder, a tool that prints nothing for minutes),
    so the job cannot be stopped. The watchdog kills the child from its own thread; the blocked
    read then sees EOF and the caller carries on and checks `should_cancel` itself."""
    stop = threading.Event()

    def cancelled() -> bool:
        return job_id() if callable(job_id) else should_cancel(job_id)

    def watch() -> None:
        while not stop.wait(interval):
            if cancelled():
                with contextlib.suppress(OSError):
                    proc.kill()
                return

    watcher = threading.Thread(target=watch, daemon=True, name="kill-on-cancel")
    watcher.start()
    try:
        yield
    finally:
        stop.set()
