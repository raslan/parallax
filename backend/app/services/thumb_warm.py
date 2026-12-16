"""The background thumbnail job: once a library's scan or watcher pass is done, make the thumbnails
the library lacks, so the first visit to a grid is not the slow one. It is its own Job (progress and
cancel on the Jobs page), never part of the scan, and does nothing when nothing is missing.
"""

import concurrent.futures as _cf
import contextlib

from sqlalchemy.exc import SQLAlchemyError

from app.database import SessionLocal
from app.models.file import File
from app.models.image import ImageFile, ImageStatus
from app.models.job import Job, JobStatus, JobType
from app.services import thumbs
from app.services.common import arm_cancel, clear_cancel, fail_job, now, should_cancel
from app.services.scope import Scope, in_scope
from app.services.thumbnail_common import THUMBNAIL_GEN_LIMIT


def _missing(db, kind: thumbs.Kind, library_id: int, scope: Scope | None) -> list[tuple[int, str]]:
    if kind == "video":
        rows = db.query(File.id, File.path).filter(File.library_id == library_id).all()
    else:
        rows = (
            db.query(ImageFile.id, ImageFile.path)
            .filter(ImageFile.library_id == library_id, ImageFile.status != ImageStatus.FAILED)
            .all()
        )
    have = thumbs.present(kind) | thumbs.recently_failed(kind)
    return [(i, p) for i, p in rows if i not in have and in_scope(p, scope)]


def warm(
    kind: thumbs.Kind, library_id: int, scope: Scope | None = None, job_id: int | None = None
) -> None:
    """Make the missing thumbnails of a library (or a folder of it). A caller that made the Job
    first (the on-demand route) passes `job_id`; after a scan the job is made here, and only when
    something is missing."""
    db = SessionLocal()
    try:
        missing = _missing(db, kind, library_id, scope)
        job = db.get(Job, job_id) if job_id is not None else None
        if not missing and job is None:
            return
        if job is None:
            job = Job(type=JobType.THUMBNAIL_WARM, library_id=library_id)
            db.add(job)
        job.status = JobStatus.RUNNING
        job.total_files = len(missing)
        job.started_at = now()
        db.commit()
        db.refresh(job)
        job_id = job.id
        arm_cancel(job_id)

        def alive(file_id: int, path: str) -> bool:
            model = File if kind == "video" else ImageFile
            with SessionLocal() as s:
                return (
                    s.query(model.id).filter(model.id == file_id, model.path == path).first()
                    is not None
                )

        def one(file_id: int, path: str) -> None:
            # A row forgotten mid-run (Purge all, library removed, file pruned) must not keep a
            # thumbnail that a later row with the same reused id would be served.
            if not alive(file_id, path):
                return
            with contextlib.suppress(OSError):
                thumbs.get(kind, file_id, path)
                if not alive(file_id, path):
                    thumbs.drop(kind, file_id)

        completed = 0
        cancelled = False
        with _cf.ThreadPoolExecutor(
            max_workers=THUMBNAIL_GEN_LIMIT, thread_name_prefix="thumb-warm"
        ) as pool:
            pending = {pool.submit(one, i, p) for i, p in missing}
            while pending:
                done, pending = _cf.wait(pending, timeout=2.0)
                completed += len(done)
                if should_cancel(job_id):
                    cancelled = True
                    for fut in pending:
                        fut.cancel()
                    _cf.wait(pending)
                    pending = set()
                job.processed_files = completed
                if not cancelled:
                    job.progress = min(99.0, completed / len(missing) * 100)
                db.commit()

        job.status = JobStatus.CANCELLED if cancelled else JobStatus.COMPLETED
        if not cancelled:
            job.progress = 100.0
        job.finished_at = now()
        db.commit()
    except (OSError, SQLAlchemyError) as e:
        if job_id is not None:
            fail_job(db, db.get(Job, job_id), e)
    finally:
        if job_id is not None:
            clear_cancel(job_id)
        db.close()


def enqueue(kind: thumbs.Kind, library_id: int) -> None:
    """Queue the warm-up behind whatever is running; a no-op where the queue is not started."""
    from app.queue import enqueue_threadsafe

    with contextlib.suppress(RuntimeError):
        enqueue_threadsafe(None, warm, kind, library_id)
