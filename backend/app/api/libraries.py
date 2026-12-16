import os

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.utils import active_job_exists
from app.database import get_db
from app.models.file import File
from app.models.job import Job, JobStatus, JobType, video_library_job_filter
from app.models.library import Library
from app.queue import enqueue
from app.schemas import (
    DeleteDuplicatesRequest,
    DuplicateCriteriaRequest,
    LibraryRead,
)
from app.services import originals, originals_catalogue, stats, thumbs
from app.services.scanner import scan_library
from app.services.scope import resolve_scope

router = APIRouter(prefix="/libraries", tags=["libraries"])


def _with_counts(libs: list[Library], db: Session) -> list[LibraryRead]:
    ids = [lib.id for lib in libs]
    if not ids:
        return []
    counts = dict(
        db.query(File.library_id, func.count(File.id))
        .filter(File.library_id.in_(ids))
        .group_by(File.library_id)
        .all()
    )
    out = []
    for lib in libs:
        lr = LibraryRead.model_validate(lib)
        lr.file_count = counts.get(lib.id, 0)
        out.append(lr)
    return out


@router.get("", response_model=list[LibraryRead])
def list_libraries(db: Session = Depends(get_db)):
    libs = db.query(Library).order_by(Library.created_at).all()
    return _with_counts(libs, db)


def _remove_files(db: Session, library_id: int, file_ids: list[int]) -> None:
    """Move library files into their folder's `_originals/` and forget their rows — the whole of
    Cleanup's and Duplicates' delete.

    A backup is never overwritten (`originals.back_up`). A file that cannot be moved (read-only
    folder, permissions) stays on disk *and* in the library; the files that did move are
    committed first, so no row is left pointing at a path that no longer exists, and the failure
    is reported rather than aborting the batch half-way.
    """
    removed = removed_bytes = 0
    failed: list[str] = []
    for file_id in file_ids:
        f = db.get(File, file_id)
        if not f or f.library_id != library_id:
            continue
        if os.path.exists(f.path):
            try:
                originals.back_up(db, "video", f.path)
            except OSError as exc:
                failed.append(f"{f.filename} ({exc})")
                continue
            # Only a file that was really on disk counts as removed.
            removed += 1
            removed_bytes += f.size or 0
        thumbs.drop("video", f.id)
        db.delete(f)
    db.commit()
    stats.record_removal("video", removed, removed_bytes)
    if failed:
        raise HTTPException(500, "Could not move: " + ", ".join(failed))


def delete_library(library_id: int, delete_leftovers: bool = False, db: Session = Depends(get_db)):
    from app.models.schedule import Schedule
    from app.services.common import request_cancel

    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    # Stop watcher first so no new file records are inserted while we clean up
    from app.services import fs_watcher

    fs_watcher.unwatch_library(library_id, kind="video")
    # Signal any running jobs for this library to stop. Only video-library job types: image and
    # audio library ids count from 1 too, and `Job` has no kind column (see models/job.py).
    active_jobs = (
        db.query(Job)
        .filter(
            Job.library_id == library_id,
            video_library_job_filter(),
            Job.status.in_([JobStatus.RUNNING, JobStatus.PENDING]),
        )
        .all()
    )
    for job in active_jobs:
        request_cancel(job.id)
    db.query(Job).filter(Job.library_id == library_id, video_library_job_filter()).update(
        {Job.library_id: None}, synchronize_session=False
    )
    files = db.query(File).filter(File.library_id == library_id).all()
    for f in files:
        thumbs.drop("video", f.id)
        db.delete(f)
    db.query(Schedule).filter(Schedule.library_id == library_id).delete(synchronize_session=False)
    lib_path = lib.path
    db.delete(lib)
    db.commit()

    # Belt-and-suspenders: remove any File records that still reference this
    # library_id (background jobs may have inserted after we started deleting).
    lingering = db.query(File).filter(File.library_id == library_id).all()
    if lingering:
        for f in lingering:
            thumbs.drop("video", f.id)
            db.delete(f)
        db.commit()

    if delete_leftovers:
        originals_catalogue.delete_under(db, "video", lib_path)
    else:
        originals_catalogue.drop_thumbnails(db, "video", lib_path)


@router.post("/{library_id}/scan", status_code=202)
async def trigger_scan(library_id: int, full: bool = False, db: Session = Depends(get_db)):
    """Look for new, changed and removed files. A file whose size and date are unchanged keeps its
    metadata; with `full` every file is read again."""
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    if active_job_exists(db, library_id, JobType.SCAN):
        raise HTTPException(409, "A scan is already running for this library")
    await enqueue(None, scan_library, library_id, full)
    return {"message": "Scan queued"}


def _scope_or_400(lib: Library, folder: str | None, recurse: bool | None):
    try:
        return resolve_scope(lib.path, folder, recurse)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


@router.post("/{library_id}/find-duplicates", status_code=202)
async def find_duplicates_endpoint(
    library_id: int,
    body: DuplicateCriteriaRequest = Body(default=DuplicateCriteriaRequest()),
    folder: str | None = None,
    recurse: bool | None = None,
    db: Session = Depends(get_db),
):
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    scope = _scope_or_400(lib, folder, recurse)
    file_count = db.query(func.count(File.id)).filter(File.library_id == library_id).scalar()
    if file_count == 0:
        raise HTTPException(
            422, "Scan the library first to index files before checking for duplicates"
        )
    if active_job_exists(db, library_id, JobType.DUPLICATES):
        raise HTTPException(409, "A duplicate scan is already running for this library")
    from app.services.duplicates import find_duplicates

    job = Job(type=JobType.DUPLICATES, status=JobStatus.PENDING, library_id=library_id)
    db.add(job)
    db.commit()
    db.refresh(job)
    await enqueue(job.id, find_duplicates, library_id, job.id, body.model_dump(), scope)
    return {"job_id": job.id, "message": "Duplicate extraction queued"}


@router.post("/{library_id}/measure-estimators", status_code=202)
async def measure_estimators_endpoint(
    library_id: int,
    folder: str | None = None,
    recurse: bool | None = None,
    db: Session = Depends(get_db),
):
    """Measure the Compression Estimators of the files in scope that have none: two numbers read
    from each video's own stream that sharpen the Compress size estimate."""
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    scope = _scope_or_400(lib, folder, recurse)
    if db.query(func.count(File.id)).filter(File.library_id == library_id).scalar() == 0:
        raise HTTPException(422, "Scan the library first to index files")
    if active_job_exists(db, library_id, JobType.COMPRESS_ESTIMATORS):
        raise HTTPException(409, "Compression Estimators are already being measured")
    from app.services.estimators import run_estimators_job

    job = Job(type=JobType.COMPRESS_ESTIMATORS, status=JobStatus.PENDING, library_id=library_id)
    db.add(job)
    db.commit()
    db.refresh(job)
    await enqueue(job.id, run_estimators_job, job.id, library_id, scope)
    return {"job_id": job.id, "message": "Measuring queued"}


@router.post("/{library_id}/warm-thumbnails", status_code=202)
async def warm_thumbnails_endpoint(
    library_id: int,
    folder: str | None = None,
    recurse: bool | None = None,
    db: Session = Depends(get_db),
):
    """Make the thumbnails the files in scope are missing, in the background."""
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    scope = _scope_or_400(lib, folder, recurse)
    if active_job_exists(db, library_id, JobType.THUMBNAIL_WARM):
        raise HTTPException(409, "Thumbnails are already being made for this library")
    from app.services.thumb_warm import warm

    job = Job(type=JobType.THUMBNAIL_WARM, status=JobStatus.PENDING, library_id=library_id)
    db.add(job)
    db.commit()
    db.refresh(job)
    await enqueue(job.id, warm, "video", library_id, scope, job.id)
    return {"job_id": job.id, "message": "Making thumbnails queued"}


@router.delete("/{library_id}/duplicates", status_code=204)
def delete_duplicates_endpoint(
    library_id: int,
    body: DeleteDuplicatesRequest,
    db: Session = Depends(get_db),
):
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    _remove_files(db, library_id, body.file_ids)


@router.delete("/{library_id}/cleanup", status_code=204)
def delete_cleanup_files(
    library_id: int,
    body: DeleteDuplicatesRequest,
    db: Session = Depends(get_db),
):
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    _remove_files(db, library_id, body.file_ids)
