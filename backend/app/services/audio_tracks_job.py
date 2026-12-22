"""The Audio Controls page's queued job: one change per file, run through `audio_tracks`."""

import concurrent.futures as _cf
import json
import logging
import os
import queue as _queue
import threading
from collections.abc import Callable

from sqlalchemy import and_
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.job import Job, JobStatus, JobType
from app.models.settings import get_setting
from app.services import folder_busy, stream_cache
from app.services.audio_tracks import TrackChange, TrackChangeError, TracksChanged, apply_change
from app.services.common import (
    FileOutcomes,
    arm_cancel,
    clear_cancel,
    fail_job,
    file_version,
    log,
    now,
    should_cancel,
    write_queued_logs,
)
from app.services.compressor import _rescan_after_job

logger = logging.getLogger(__name__)

# Jobs that rewrite or move files.
_CHANGES_FILES = (
    JobType.COMPRESS,
    JobType.TOOLBOX_FIX,
    JobType.SPLICE_MERGE,
    JobType.FOLDER_MERGE,
    JobType.AUDIO_TRACKS,
)
_create_lock = threading.Lock()


class FilesBusy(RuntimeError):
    pass


def create_job(db: Session, changes: list[dict]) -> int:
    paths = [c["path"] for c in changes]
    active = and_(
        Job.type.in_(_CHANGES_FILES), Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING])
    )
    # Two requests at once must not both find the files free.
    with _create_lock:
        if folder_busy.is_busy(db, paths, active):
            raise FilesBusy(
                "Another job or download is working on these files. Try again when it has finished."
            )
        job = Job(
            type=JobType.AUDIO_TRACKS,
            status=JobStatus.PENDING,
            # `video_paths` is what makes a folder rename or merge see the files as busy.
            settings=json.dumps({"changes": changes, "video_paths": paths}),
            total_files=len(changes),
        )
        db.add(job)
        db.commit()
        return job.id


def _change_file(
    entry: dict,
    job_id: int,
    progress: Callable[[float], None],
    note: Callable[[str, str], None],
) -> str | None:
    """Make one file's change. Why it was not made, or None."""
    path = entry["path"]
    # Same languages and titles can still be other tracks in other places.
    try:
        unchanged = file_version(os.stat(path)) == entry["version"]
    except OSError:
        unchanged = False
    if not unchanged:
        return "file changed since you opened it"
    change = TrackChange(
        expect=tuple((t["language"], t["title"]) for t in entry["expect"]),
        remove=frozenset(entry["remove"]),
        combine=tuple(entry["combine"]),
        default=entry["default"],
        languages={int(k): v for k, v in entry["languages"].items()},
    )
    try:
        apply_change(path, change, job_id=job_id, progress=progress, note=note)
    except TracksChanged:
        return "skipped, tracks changed"
    except TrackChangeError as exc:
        return str(exc)
    stream_cache.forget(path)
    # The new file keeps the old date, so a library scan would not look at it again.
    _rescan_after_job(path, path)
    return None


def _run_files(db: Session, job: Job, changes: list[dict], workers: int) -> FileOutcomes:
    job_id, total = job.id, len(changes)
    outcomes = FileOutcomes()
    notes: _queue.SimpleQueue = _queue.SimpleQueue()
    fracs: dict[str, float] = {}
    lock = threading.Lock()

    def do_one(entry: dict) -> str | None:
        if should_cancel(job_id):
            return "Cancelled"
        path = entry["path"]
        name = os.path.basename(path)

        def progress(frac: float) -> None:
            with lock:
                fracs[path] = frac

        progress(0.0)
        notes.put(("info", f"Changing: {name}"))

        def note(level: str, message: str) -> None:
            notes.put((level, f"{name}: {message}"))

        try:
            return _change_file(entry, job_id, progress, note)
        finally:
            with lock:
                fracs.pop(path, None)

    def flush() -> None:
        write_queued_logs(db, job_id, notes)
        with lock:
            in_flight = sum(fracs.values())
            names = [os.path.basename(p) for p in fracs]
        processed = outcomes.completed + outcomes.failed
        job.progress = min((processed + in_flight) / total * 100, 99.0)
        job.processed_files = processed
        if outcomes.failed:
            job.error = outcomes.message()
        job.current_file = " · ".join(names)
        db.commit()

    with _cf.ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(do_one, entry): entry["path"] for entry in changes}
        pending = set(futures)
        while pending:
            done, pending = _cf.wait(pending, timeout=2.0)
            for future in done:
                try:
                    error = future.result()
                except Exception as exc:
                    # One file blowing up costs only itself.
                    logger.exception("Changing the audio tracks of %s failed", futures[future])
                    error = str(exc) or type(exc).__name__
                outcomes.record(futures[future], error is None, error, notes)
            flush()
    return outcomes


def run_audio_tracks_job(job_id: int) -> None:
    db = SessionLocal()
    job = None
    try:
        # Conditional, so a cancel that lands first is not overwritten.
        started = (
            db.query(Job)
            .filter(Job.id == job_id, Job.status == JobStatus.PENDING)
            .update({"status": JobStatus.RUNNING, "started_at": now()})
        )
        db.commit()
        if not started:
            return
        job = db.get_one(Job, job_id)
        settings = json.loads(job.settings)
        changes = settings["changes"]
        workers = max(1, int(get_setting(db, "max_concurrent_audio_transcodes", "1")))

        arm_cancel(job_id)
        outcomes = _run_files(db, job, changes, workers)
        cancelled = should_cancel(job_id)

        done, failed, total = outcomes.completed, outcomes.failed, len(changes)
        job.settings = json.dumps({**settings, "results": outcomes.results})
        if cancelled:
            job.status = JobStatus.CANCELLED
            job.current_file = f"{done}/{total} done before cancel"
        else:
            job.status = JobStatus.FAILED if failed and not done else JobStatus.COMPLETED
            job.progress = 100.0
            job.current_file = f"{done}/{total} changed"
        job.finished_at = now()
        db.commit()
        verdict = "cancelled" if cancelled else "complete"
        log(db, job_id, f"Audio track changes {verdict}: {done} succeeded, {failed} failed")
    except Exception as exc:
        logger.exception("Audio tracks job %s failed", job_id)
        fail_job(db, job, exc)
    finally:
        clear_cancel(job_id)
        db.close()
