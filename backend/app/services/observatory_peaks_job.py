"""The Observatory peaks job: one small job per (root, file), queued lazily by the first request
for a waveform. `Job.settings` is `{"root_id": N, "rel_path": "..."}`; a second request while one
is pending or running is answered "computing" without a second job. Peaks are stored with the
file's size and mtime at decode time and are stale when either differs. A decode failure stores a
`failed` marker (not retried until the file changes); a cancel or a vanished file stores nothing.
"""

import json
import threading
from dataclasses import dataclass

from app.database import SessionLocal
from app.models.job import Job, JobStatus, JobType
from app.models.observatory import ObsEntry, ObsPeaks
from app.observatory_db import ObsSession
from app.services import observatory_files as files
from app.services.common import arm_cancel, clear_cancel, fail_job, log, now, should_cancel
from app.services.observatory_peaks import (
    PeaksCancelled,
    PeaksDecodeError,
    compute_peaks,
    decode_timeout,
)

BUCKETS = 1024
# The queue has one global concurrency limit and no per-type cap; peaks read whole files (often
# over a NAS), so at most two decode at once however many workers are free.
_DECODE_SLOTS = threading.BoundedSemaphore(2)
_create_lock = threading.Lock()


@dataclass
class PeaksState:
    """`data` is set when peaks (or a failed marker) are ready; otherwise a job is active and
    `queue` carries the arguments to put it on the queue when this call created it."""

    data: bytes | None = None
    failed: bool = False
    queue: tuple[int, int, str] | None = None  # (job_id, root_id, rel_path)


def _active(db, root_id: int, rel: str) -> bool:
    for (settings,) in db.query(Job.settings).filter(
        Job.type == JobType.OBSERVATORY_PEAKS,
        Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING]),
    ):
        try:
            s = json.loads(settings or "{}")
        except ValueError:
            continue
        if s.get("root_id") == root_id and s.get("rel_path") == rel:
            return True
    return False


def peaks_state(obs, main, root: int | None, path: str) -> PeaksState:
    """Blocking (call off the event loop). Raises the serving errors for an unknown, missing,
    vanished or non-audio file (404) or a malformed path (400). Closes `obs`."""
    try:
        served = files.resolve(obs, root, path)
    except files.NotMedia:
        raise files.NotServable("No waveform for this kind of file") from None
    if served.kind != "audio":
        raise files.NotServable("No waveform for this kind of file")
    row = obs.get(ObsPeaks, (served.root_id, served.rel))
    fresh = (
        row is not None
        and row.src_size == served.size
        and row.src_mtime_ns == served.mtime_ns
        and (row.failed or (row.buckets is not None and len(row.buckets) == BUCKETS))
    )
    if fresh:
        failed = bool(row.failed)
        data = bytes(BUCKETS) if failed else bytes(row.buckets)
        obs.close()
        return PeaksState(data=data, failed=failed)
    obs.close()
    with _create_lock:
        if _active(main, served.root_id, served.rel):
            return PeaksState()
        job = Job(
            type=JobType.OBSERVATORY_PEAKS,
            status=JobStatus.PENDING,
            settings=json.dumps({"root_id": served.root_id, "rel_path": served.rel}),
        )
        main.add(job)
        main.commit()
        return PeaksState(queue=(job.id, served.root_id, served.rel))


async def queue_peaks(job_id: int, root_id: int, rel: str) -> None:
    from app.queue import enqueue

    await enqueue(job_id, run_peaks_job, job_id, root_id, rel)


def _store(root_id: int, rel: str, buckets: bytes | None, size: int, mtime_ns: int) -> None:
    obs = ObsSession()
    try:
        row = obs.get(ObsPeaks, (root_id, rel))
        if row is None:
            row = ObsPeaks(root_id=root_id, rel_path=rel)
            obs.add(row)
        row.buckets = buckets
        row.failed = buckets is None
        row.src_size = size
        row.src_mtime_ns = mtime_ns
        obs.commit()
    finally:
        obs.close()


def run_peaks_job(job_id: int, root_id: int, rel: str) -> None:
    """Job body (a queue worker thread): decode, store, end its own Job row. No database session
    is held while ffmpeg runs."""
    db = SessionLocal()
    job: Job | None = None
    try:
        job = db.get(Job, job_id)
        if job is None:
            return
        job.status = JobStatus.RUNNING
        job.started_at = now()
        job.current_file = rel
        db.commit()
        arm_cancel(job_id)

        obs = ObsSession()
        try:
            entry = obs.get(ObsEntry, (root_id, rel))
            duration = entry.duration if entry is not None else None
            served = files.resolve(obs, root_id, rel)  # closes obs
        finally:
            obs.close()
        db.close()  # nothing held across the decode

        buckets: bytes | None = None
        error: Exception | None = None
        with _DECODE_SLOTS:
            try:
                buckets = compute_peaks(
                    served.real,
                    BUCKETS,
                    lambda: should_cancel(job_id),
                    decode_timeout(duration),
                )
            except PeaksCancelled:
                db = SessionLocal()
                job = db.get(Job, job_id)
                job.status = JobStatus.CANCELLED
                job.current_file = None
                job.finished_at = now()
                db.commit()
                log(db, job_id, "Waveform cancelled")
                return
            except PeaksDecodeError as e:
                error = e
            except Exception as e:  # noqa: BLE001 - any failure is marked, never retried by a request
                error = e
        _store(root_id, rel, buckets, served.size, served.mtime_ns)

        db = SessionLocal()
        job = db.get(Job, job_id)
        if error is not None:
            log(db, job_id, f"Could not draw a waveform: {error}", "error")
            fail_job(db, job, error)
        else:
            job.status = JobStatus.COMPLETED
            job.progress = 100.0
            job.current_file = None
            job.finished_at = now()
            db.commit()
    except Exception as e:  # noqa: BLE001 - the row must end FAILED, never stay RUNNING
        # Includes a vanished or unlisted file: nothing is stored, the next request answers 404.
        db.close()
        db = SessionLocal()
        fail_job(db, db.get(Job, job_id), e)
    finally:
        clear_cancel(job_id)
        db.close()
