from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.utils import active_job_exists
from app.database import get_db
from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.job import AUDIO_LIBRARY_JOB_TYPES, Job, JobStatus, JobType
from app.schemas import (
    AudioDuplicateCriteriaRequest,
    AudioLibraryRead,
)
from app.services import originals_catalogue, playback_copy
from app.services.common import request_cancel
from app.services.scope import resolve_scope

router = APIRouter(prefix="/audio-libraries", tags=["audio-libraries"])


def _with_counts(libs: list[AudioLibrary], db: Session) -> list[AudioLibraryRead]:
    ids = [lib.id for lib in libs]
    if not ids:
        return []
    counts = dict(
        db.query(AudioFile.library_id, func.count(AudioFile.id))
        .filter(AudioFile.library_id.in_(ids))
        .group_by(AudioFile.library_id)
        .all()
    )
    return [
        AudioLibraryRead(
            id=lib.id,
            name=lib.name,
            path=lib.path,
            created_at=lib.created_at,
            last_scanned_at=lib.last_scanned_at,
            file_count=counts.get(lib.id, 0),
        )
        for lib in libs
    ]


def _to_read(lib: AudioLibrary, db: Session) -> AudioLibraryRead:
    return _with_counts([lib], db)[0]


@router.get("", response_model=list[AudioLibraryRead])
def list_audio_libraries(db: Session = Depends(get_db)):
    libs = db.query(AudioLibrary).order_by(AudioLibrary.name).all()
    return _with_counts(libs, db)


def delete_audio_library(
    library_id: int, delete_leftovers: bool = False, db: Session = Depends(get_db)
):
    lib = db.get(AudioLibrary, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")

    # Stop watcher first so no new audio records are inserted while we clean up
    from app.services import fs_watcher

    fs_watcher.unwatch_library(library_id, kind="audio")

    _audio_job_types = AUDIO_LIBRARY_JOB_TYPES
    active_jobs = (
        db.query(Job)
        .filter(
            Job.library_id == library_id,
            Job.type.in_(_audio_job_types),
            Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING]),
        )
        .all()
    )
    for job in active_jobs:
        request_cancel(job.id)

    # Null out library_id on audio job records (FK prevents library delete
    # otherwise). Scoped to audio job types — library ids collide across
    # video/image/audio and Job has no kind column.
    db.query(Job).filter(Job.library_id == library_id, Job.type.in_(_audio_job_types)).update(
        {Job.library_id: None}, synchronize_session=False
    )
    db.query(AudioFile).filter(AudioFile.library_id == library_id).delete()
    lib_path = lib.path
    db.delete(lib)
    db.commit()

    # Belt-and-suspenders: remove any AudioFile records still referencing this
    # library_id (background jobs may have inserted after we started deleting).
    lingering = (
        db.query(AudioFile.id).filter(AudioFile.library_id == library_id).first() is not None
    )
    if lingering:
        db.query(AudioFile).filter(AudioFile.library_id == library_id).delete()
        db.commit()
    playback_copy.clear()  # no copy of a removed library's audio stays behind

    if delete_leftovers:
        originals_catalogue.delete_under(db, "audio", lib_path)
    else:
        originals_catalogue.drop_thumbnails(db, "audio", lib_path)


@router.post("/{library_id}/scan", status_code=202)
async def scan_audio_library_endpoint(
    library_id: int, full: bool = False, db: Session = Depends(get_db)
):
    """Look for new, changed and removed files. A file whose size and date are unchanged keeps its
    metadata; with `full` every file is read again."""
    lib = db.get(AudioLibrary, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")

    if active_job_exists(db, library_id, JobType.AUDIO_SCAN):
        raise HTTPException(409, "A scan is already running for this library")

    job = Job(type=JobType.AUDIO_SCAN, status=JobStatus.PENDING, library_id=library_id)
    db.add(job)
    db.commit()
    db.refresh(job)

    from app.queue import enqueue
    from app.services.audio_scanner import scan_audio_library

    await enqueue(job.id, scan_audio_library, library_id, job.id, full)
    return {"job_id": job.id}


@router.post("/{library_id}/find-duplicates", status_code=202)
async def find_audio_duplicates_endpoint(
    library_id: int,
    body: AudioDuplicateCriteriaRequest = Body(default=AudioDuplicateCriteriaRequest()),
    folder: str | None = None,
    recurse: bool | None = None,
    db: Session = Depends(get_db),
):
    lib = db.get(AudioLibrary, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    try:
        scope = resolve_scope(lib.path, folder, recurse)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    file_count = (
        db.query(func.count(AudioFile.id)).filter(AudioFile.library_id == library_id).scalar()
    )
    if file_count == 0:
        raise HTTPException(
            422, "Scan the library first to index files before checking for duplicates"
        )
    if active_job_exists(db, library_id, JobType.AUDIO_DUPLICATES):
        raise HTTPException(409, "A duplicate scan is already running for this library")

    job = Job(type=JobType.AUDIO_DUPLICATES, status=JobStatus.PENDING, library_id=library_id)
    db.add(job)
    db.commit()
    db.refresh(job)

    from app.queue import enqueue
    from app.services.audio_duplicates import find_audio_duplicates

    await enqueue(job.id, find_audio_duplicates, library_id, job.id, body.model_dump(), scope)
    return {"job_id": job.id, "message": "Shared-audio scan queued"}
