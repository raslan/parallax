"""The Observatory scan job: queue wiring around `observatory_scanner.scan_root`.

The root a job scans travels in `Job.settings` as `{"root_id": N}` (the same JSON-blob pattern the
subtitle and compress jobs use for their parameters; `Job.library_id` is for libraries and must
not be overloaded). One scan may be active per root; the queue's own concurrency decides how many
run at once.
"""

import json
import logging
import os
import threading

from app.database import SessionLocal
from app.models.job import Job, JobStatus, JobType
from app.models.observatory import ObsRoot
from app.observatory_db import ObsSession
from app.services.common import arm_cancel, clear_cancel, fail_job, log, now, should_cancel
from app.services.observatory_cover import fill_colors
from app.services.observatory_live import refresh_root as refresh_live
from app.services.observatory_roots import is_live, record_scan
from app.services.observatory_scanner import scan_root

logger = logging.getLogger(__name__)


def active_root_ids(db) -> set[int | None]:
    """The roots with a pending or running scan (None for a job with no readable root)."""
    ids: set[int | None] = set()
    for (settings,) in db.query(Job.settings).filter(
        Job.type == JobType.OBSERVATORY_SCAN,
        Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING]),
    ):
        try:
            ids.add(json.loads(settings or "{}").get("root_id"))
        except ValueError:
            ids.add(None)
    return ids


def scan_active(db, root_id: int | None = None) -> bool:
    """Is a scan of this root (or, with None, of any root) pending or running?"""
    ids = active_root_ids(db)
    return bool(ids) if root_id is None else root_id in ids


_create_lock = threading.Lock()


class ScanAlreadyActive(Exception):
    """A scan of this root is already pending or running (the route answers 409)."""

    code = "scan_active"


def create_scan_job(db, root_id: int, refresh: bool = False) -> int:
    """Blocking: the active check and the PENDING row in one step (no gap for a second scan of
    the same root); `ScanAlreadyActive` if one is already active. Call it off the event loop.
    A refresh is the same job type with `"refresh": true`, so it shares the one-per-root guard."""
    with _create_lock:
        if scan_active(db, root_id):
            raise ScanAlreadyActive("A scan is already running")
        job = Job(
            type=JobType.OBSERVATORY_SCAN,
            status=JobStatus.PENDING,
            settings=json.dumps({"root_id": root_id, **({"refresh": True} if refresh else {})}),
        )
        db.add(job)
        db.commit()
        db.refresh(job)
        return job.id


async def queue_scan(job_id: int, root_id: int, path: str, refresh: bool = False) -> None:
    from app.queue import enqueue

    extra = (True,) if refresh else ()  # a plain scan keeps its original three arguments
    await enqueue(job_id, run_scan_job, job_id, root_id, path, *extra)


def run_scan_job(job_id: int, root_id: int, path: str, refresh: bool = False) -> None:
    """Job body (runs in a queue worker thread): scan, record the root's outcome, end its own
    Job row. `path` is the folder the scan was queued for; if the root points elsewhere by the
    time it runs, nothing is scanned (the owner chooses the folder again, which resets it)."""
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
        verb = "Refreshing data for" if refresh else "Scanning"
        log(db, job_id, f"{verb} Observatory folder: {path}")

        def progress(done: int, total: int, current: str) -> None:
            job.processed_files, job.total_files = done, total
            job.progress = done / total * 100 if total else 100.0
            job.current_file = current
            db.commit()

        obs = ObsSession()
        current = _root_path(obs, root_id)
        if current is None or os.path.realpath(current) != os.path.realpath(path):
            record_scan(obs, root_id, "root_changed")
            fail_job(
                db,
                job,
                RuntimeError(
                    "The Observatory folder changed. Choose it again in Observatory settings "
                    "to rescan."
                ),
            )
            return
        result = scan_root(root_id, obs, lambda: should_cancel(job_id), progress, refresh=refresh)

        if result.cancelled:
            job.status = JobStatus.CANCELLED
            job.current_file = None
            job.finished_at = now()
            db.commit()
            log(db, job_id, "Observatory scan cancelled")
        elif result.status == "unavailable":
            record_scan(obs, root_id, "unavailable")
            log(db, job_id, "The folder is missing or shows no files; nothing was changed", "error")
            fail_job(db, job, FileNotFoundError(f"Observatory folder is not available: {path}"))
        else:

            def stop() -> bool:  # cancelled, or its library was removed meanwhile
                return should_cancel(job_id) or not is_live(obs, root_id)

            if not stop():
                try:  # Live Photo pairing is a bonus: a failure here never fails the scan
                    refresh_live(obs, root_id, stop)
                except Exception:  # noqa: BLE001
                    logger.exception("Observatory Live Photo pairing failed")
                    obs.rollback()
            if not stop():
                try:  # so is the folder colour (bounded per scan; a bad image never aborts it)
                    fill_colors(obs, root_id, stop)
                except Exception:  # noqa: BLE001
                    logger.exception("Observatory folder colours failed")
                    obs.rollback()
            record_scan(obs, root_id, "ok", ok=True)  # a removed root is skipped inside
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
                f"{result.removed} removed, {result.favorites_removed} favorites dropped, "
                f"{result.names_removed} folder names dropped, {result.skipped} skipped"
                + (
                    f", {result.empty_kept} empty folders kept (is a drive missing?)"
                    if result.empty_kept
                    else ""
                ),
            )
    except Exception as e:  # noqa: BLE001 - the row must end FAILED, never stay RUNNING
        fail_job(db, job, e)
    finally:
        clear_cancel(job_id)
        _purge_if_removed(root_id)
        if obs is not None:
            obs.close()
        db.close()


def _purge_if_removed(root_id: int) -> None:
    """If the library was removed while this job ran, delete whatever it wrote late (its index
    and cache files). Favorites and names are untouched."""
    from app.services.observatory_cache import remove_library_cache
    from app.services.observatory_roots import purge_if_removed

    session = ObsSession()
    try:
        if purge_if_removed(session, root_id):
            remove_library_cache(root_id)
    except Exception:  # noqa: BLE001 - the start-up sweep still catches the cache files
        logger.exception("Observatory clean-up after a removal failed")
    finally:
        session.close()


def _root_path(obs, root_id: int) -> str | None:
    row = obs.get(ObsRoot, root_id)
    path = row.path if row is not None and row.removed_at is None else None
    obs.commit()
    return path
