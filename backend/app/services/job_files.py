"""Which files each job holds, how far along each one is, and what became of it.

In memory only: a restart cancels every job (`main.py`), so there is nothing to bring back.
"""

import os
import threading
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from typing import Literal

from sqlalchemy.orm import Session

from app.models.job import Job

Kind = Literal["video", "audio", "image"]
State = Literal["queued", "running", "done", "skipped", "failed"]

_KEEP_FINISHED = 50


@dataclass(frozen=True)
class ClaimedFile:
    id: int
    path: str
    size: int
    codec: str | None = None


@dataclass
class _Entry:
    file: ClaimedFile
    state: State = "queued"
    progress: float = 0.0
    error: str | None = None
    result_path: str | None = None
    result_size: int | None = None


@dataclass
class _JobFiles:
    kind: Kind
    entries: dict[str, _Entry] = field(default_factory=dict)
    released: bool = False


_lock = threading.Lock()
_jobs: dict[int, _JobFiles] = {}


class FilesBusy(Exception):
    """Files that a waiting or running job still has to finish."""

    def __init__(self, names: list[str]) -> None:
        self.names = names
        more = len(names) - 1
        subject = f"{names[0]} and {more} more are" if more else f"{names[0]} is"
        super().__init__(f"{subject} already in a job. Wait for it to finish, or stop it.")


def _refuse(kind: Kind, ids: set[int]) -> None:
    names = [
        os.path.basename(e.file.path)
        for job in _jobs.values()
        if job.kind == kind and not job.released
        for e in job.entries.values()
        if e.file.id in ids and e.state in ("queued", "running")
    ]
    if names:
        raise FilesBusy(names)


def refuse_busy(kind: Kind, ids: Iterable[int]) -> None:
    with _lock:
        _refuse(kind, set(ids))


def refuse_busy_paths(paths: Iterable[str | None]) -> None:
    wanted = set(paths)
    with _lock:
        names = [
            os.path.basename(path)
            for job in _jobs.values()
            if not job.released
            for path, entry in job.entries.items()
            if path in wanted and entry.state in ("queued", "running")
        ]
    if names:
        raise FilesBusy(names)


def claim(job_id: int, kind: Kind, files: Sequence[ClaimedFile]) -> None:
    with _lock:
        _refuse(kind, {f.id for f in files})
        _jobs.pop(job_id, None)
        _jobs[job_id] = _JobFiles(kind, {f.path: _Entry(f) for f in files})


def commit_with_files(db: Session, job: Job, kind: Kind, files: Sequence[ClaimedFile]) -> int:
    """Save a new job together with its hold on `files`: both happen, or neither."""
    db.add(job)
    db.flush()
    job_id = job.id
    try:
        claim(job_id, kind, files)
    except FilesBusy:
        db.rollback()
        raise
    try:
        db.commit()
    except Exception:
        forget([job_id])
        raise
    return job_id


def set_progress(job_id: int, path: str, fraction: float) -> None:
    with _lock:
        entry = _entry(job_id, path)
        if entry and entry.state in ("queued", "running"):
            entry.state = "running"
            entry.progress = fraction


def finish_file(job_id: int, path: str, error: str | None, result_path: str | None = None) -> None:
    size = None
    if error is None and result_path:
        try:
            size = os.path.getsize(result_path)
        except OSError:
            size = None
    _finish(job_id, path, "done" if error is None else "failed", error, result_path, size)


def skip_file(job_id: int, path: str, reason: str) -> None:
    """The job left the file as it was, on purpose. The snapshot's `error` says why."""
    _finish(job_id, path, "skipped", reason)


def finish_image(job_id: int, path: str, result: dict) -> None:
    """Take one of the image runners' own results: an `output`, or why there is none."""
    if result["output"]:
        finish_file(job_id, path, None, result["output"])
    elif result["skipped"]:
        skip_file(job_id, path, result["skipped"])
    else:
        finish_file(job_id, path, result["error"] or "Unknown error")


def _finish(
    job_id: int,
    path: str,
    state: State,
    error: str | None,
    result_path: str | None = None,
    result_size: int | None = None,
) -> None:
    with _lock:
        entry = _entry(job_id, path)
        if entry:
            entry.state = state
            entry.error = error
            entry.result_path = result_path
            entry.result_size = result_size


class InFlight:
    """The files a pool runner is working on right now and how far along each one is."""

    def __init__(self, job_id: int) -> None:
        self._job_id = job_id
        self._lock = threading.Lock()
        self._fractions: dict[str, float] = {}

    def start(self, path: str) -> Callable[[float], None]:
        """The callback that takes the file's progress, from 0 to 1."""
        set_progress(self._job_id, path, 0)

        def report(fraction: float) -> None:
            with self._lock:
                self._fractions[path] = fraction
            set_progress(self._job_id, path, fraction)

        return report

    def finish(self, path: str, ok: bool, error: str | None, result_path: str | None) -> None:
        """A cancelled file gets no result: nothing happened to it."""
        with self._lock:
            self._fractions.pop(path, None)
        if ok:
            finish_file(self._job_id, path, None, result_path)
        elif error != "Cancelled":
            finish_file(self._job_id, path, error or "Unknown error")

    def now(self) -> tuple[float, list[str]]:
        """The sum of the fractions, and the names of the files."""
        with self._lock:
            names = [os.path.basename(p) for p in self._fractions]
            return sum(self._fractions.values()), names


def _entry(job_id: int, path: str) -> _Entry | None:
    job = _jobs.get(job_id)
    return job.entries.get(path) if job else None


def release(job_id: int) -> None:
    with _lock:
        job = _jobs.pop(job_id, None)
        if job is None:
            return
        for entry in job.entries.values():
            if entry.state == "running":
                entry.state = "queued"
        job.released = True
        _jobs[job_id] = job  # last in, so the oldest finished job is the first to go
        finished = [i for i, j in _jobs.items() if j.released]
        for old in finished[:-_KEEP_FINISHED]:
            del _jobs[old]


def forget(job_ids: Iterable[int]) -> None:
    with _lock:
        for job_id in job_ids:
            _jobs.pop(job_id, None)


def reset() -> None:
    with _lock:
        _jobs.clear()


def active_progress(job_id: int) -> dict[int, float]:
    with _lock:
        job = _jobs.get(job_id)
        if job is None:
            return {}
        return {e.file.id: e.progress for e in job.entries.values() if e.state == "running"}


def snapshot(job_id: int) -> dict | None:
    with _lock:
        job = _jobs.get(job_id)
        if job is None:
            return None
        return {
            "kind": job.kind,
            "files": [
                {
                    "id": e.file.id,
                    "path": e.file.path,
                    "state": e.state,
                    "size": e.file.size,
                    "codec": e.file.codec,
                    "result_path": e.result_path,
                    "result_size": e.result_size,
                    "error": e.error,
                }
                for e in job.entries.values()
            ],
        }
