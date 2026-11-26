"""The Observatory scan job: queue wiring around `observatory_scanner.scan_root`."""

import threading

from app.database import SessionLocal
from app.models.job import Job, JobStatus, JobType
from app.observatory_db import ObsSession
from app.services.common import arm_cancel, clear_cancel, fail_job, log, now, should_cancel
from app.services.observatory_meta import set_meta
from app.services.observatory_scanner import scan_root


def scan_active(db) -> bool:
    return (
        db.query(Job)
        .filter(
            Job.type == JobType.OBSERVATORY_SCAN,
            Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING]),
        )
        .first()
        is not None
    )


_create_lock = threading.Lock()


class ScanAlreadyActive(Exception):
    """A scan is already pending or running (the route answers 409)."""

    code = "scan_active"


def create_scan_job(db) -> int:
    """Blocking: the active check and the PENDING row in one step (no gap for a second scan);
    `ScanAlreadyActive` if one is already active. Call it off the event loop."""
    with _create_lock:
        if scan_active(db):
            raise ScanAlreadyActive("A scan is already running")
        job = Job(type=JobType.OBSERVATORY_SCAN, status=JobStatus.PENDING)
        db.add(job)
        db.commit()
        db.refresh(job)
        return job.id


async def queue_scan(job_id: int, root: str) -> None:
    from app.queue import enqueue

    await enqueue(job_id, run_scan_job, job_id, root)


async def enqueue_scan(db, root: str) -> int:
    """Create the PENDING job and queue it; `ScanAlreadyActive` if one is already active."""
    job_id = create_scan_job(db)
    await queue_scan(job_id, root)
    return job_id


def run_scan_job(job_id: int, root: str) -> None:
    """Job body (runs in a queue worker thread): scan, record meta, end its own Job row."""
    db = SessionLocal()
    obs = None
    job: Job | None = None
    try:
        job = db.get(Job, job_id)
        if job is None:
            return
        job.status = JobStatus.RUNNING
        job.started_at = now()
        db.commit()
        arm_cancel(job_id)
        log(db, job_id, f"Scanning Observatory folder: {root}")

        def progress(done: int, total: int, current: str) -> None:
            job.processed_files, job.total_files = done, total
            job.progress = done / total * 100 if total else 100.0
            job.current_file = current
            db.commit()

        obs = ObsSession()
        result = scan_root(root, obs, lambda: should_cancel(job_id), progress)

        if result.cancelled:
            job.status = JobStatus.CANCELLED
            job.current_file = None
            job.finished_at = now()
            db.commit()
            log(db, job_id, "Observatory scan cancelled")
        elif result.status == "root_changed":
            set_meta(obs, "last_scan_status", "root_changed")
            fail_job(
                db,
                job,
                RuntimeError(
                    "The Observatory folder changed. Choose it again in Observatory settings "
                    "to rescan."
                ),
            )
        elif result.status == "unavailable":
            set_meta(obs, "last_scan_status", "unavailable")
            log(db, job_id, "The folder is missing or shows no files; nothing was changed", "error")
            fail_job(db, job, FileNotFoundError(f"Observatory folder is not available: {root}"))
        else:
            set_meta(obs, "root", root)
            set_meta(obs, "last_scan_at", now().isoformat())
            set_meta(obs, "last_scan_status", "ok")
            job.status = JobStatus.COMPLETED
            job.processed_files = result.total
            job.total_files = result.total
            job.progress = 100.0
            job.current_file = None
            job.finished_at = now()
            db.commit()
            log(
                db,
                job_id,
                f"Scan complete: {result.added} added, {result.updated} updated, "
                f"{result.missing} missing, {result.skipped} skipped",
            )
    except Exception as e:  # noqa: BLE001 - the row must end FAILED, never stay RUNNING
        fail_job(db, job, e)
    finally:
        clear_cancel(job_id)
        if obs is not None:
            obs.close()
        db.close()
