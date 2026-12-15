import os
import shutil

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.utils import active_job_exists
from app.database import get_db
from app.models.file import File
from app.models.job import Job, JobStatus, JobType, video_library_job_filter
from app.models.library import Library
from app.queue import enqueue
from app.schemas import (
    BrowseResponse,
    DeleteDuplicatesRequest,
    DuplicateCriteriaRequest,
    FileRead,
    LibraryCreate,
    LibraryRead,
    LibraryUpdate,
    StatsRead,
)
from app.services import stats
from app.services.common import library_overlap
from app.services.library_folders import attach_folder
from app.services.originals_common import move_to_originals
from app.services.scanner import clear_thumbnail_failed_marker, scan_library, thumbnail_path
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


@router.post("", response_model=list[LibraryRead], status_code=201)
def create_library(body: LibraryCreate, db: Session = Depends(get_db)):
    if body.split_into_sublibraries:
        try:
            subdirs = sorted(
                e.path
                for e in os.scandir(body.path)
                if e.is_dir(follow_symlinks=True) and not e.name.startswith(".")
            )
        except (PermissionError, FileNotFoundError, NotADirectoryError) as exc:
            raise HTTPException(400, f"Cannot read directory: {exc}") from exc
        if not subdirs:
            raise HTTPException(422, "No subdirectories found at the selected path")
        from app.services import fs_watcher

        created = []
        covered = [p for (p,) in db.query(Library.path)]
        for subdir in subdirs:
            if library_overlap(covered, subdir):
                continue
            lib = Library(name=os.path.basename(subdir), path=subdir)
            db.add(lib)
            attach_folder(db, lib)
            db.commit()
            db.refresh(lib)
            covered.append(lib.path)
            created.append(lib)
            fs_watcher.watch_library(lib.id, lib.path, kind="video")
        return _with_counts(created, db)
    if not os.path.isdir(body.path):
        raise HTTPException(400, "Path does not exist or is not a directory")
    overlapping = library_overlap([p for (p,) in db.query(Library.path)], body.path)
    if overlapping:
        raise HTTPException(400, f"This folder overlaps the existing library at {overlapping}")
    lib = Library(name=body.name, path=body.path)
    db.add(lib)
    attach_folder(db, lib)
    db.commit()
    db.refresh(lib)
    from app.services import fs_watcher

    fs_watcher.watch_library(lib.id, lib.path, kind="video")
    return [lib]


@router.get("/stats", response_model=StatsRead)
def get_stats(db: Session = Depends(get_db)):
    from app.models.file import FileStatus
    from app.models.job import Job, JobStatus, JobType

    total_libraries = db.query(func.count(Library.id)).scalar()
    total_files = db.query(func.count(File.id)).scalar()
    transcoded_files = db.query(func.count(File.id)).filter(File.status == FileStatus.DONE).scalar()
    total_size = db.query(func.coalesce(func.sum(File.size), 0)).scalar()
    scanning = (
        db.query(Job)
        .filter(
            Job.type == JobType.SCAN,
            Job.status == JobStatus.RUNNING,
        )
        .first()
        is not None
    )

    return StatsRead(
        total_libraries=total_libraries,
        total_files=total_files,
        transcoded_files=transcoded_files,
        total_size_bytes=total_size,
        scanning=scanning,
    )


@router.get("/{library_id}", response_model=LibraryRead)
def get_library(library_id: int, db: Session = Depends(get_db)):
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    return lib


@router.patch("/{library_id}", response_model=LibraryRead)
def update_library(library_id: int, body: LibraryUpdate, db: Session = Depends(get_db)):
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(lib, field, value)
    db.commit()
    db.refresh(lib)
    return lib


def _remove_files(db: Session, library_id: int, file_ids: list[int]) -> None:
    """Move library files into their folder's `_originals/` and forget their rows — the whole of
    Cleanup's and Duplicates' delete.

    A backup is never overwritten (`move_to_originals`). A file that cannot be moved (read-only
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
                move_to_originals(f.path, f.filename, f.id)
            except OSError as exc:
                failed.append(f"{f.filename} ({exc})")
                continue
            # Only a file that was really on disk counts as removed.
            removed += 1
            removed_bytes += f.size or 0
        try:
            os.remove(thumbnail_path(f.id))
        except FileNotFoundError:
            pass
        clear_thumbnail_failed_marker(f.id)
        db.delete(f)
    db.commit()
    stats.record_removal("video", removed, removed_bytes)
    if failed:
        raise HTTPException(500, "Could not move: " + ", ".join(failed))


@router.get("/{library_id}/leftovers")
def library_leftovers(library_id: int, db: Session = Depends(get_db)):
    """Check for _originals/ directories inside the library path."""
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    count = 0
    total_bytes = 0
    for dirpath, dirnames, filenames in os.walk(lib.path):
        if os.path.basename(dirpath) == "_originals":
            for fname in filenames:
                try:
                    total_bytes += os.path.getsize(os.path.join(dirpath, fname))
                    count += 1
                except OSError:
                    pass
            dirnames.clear()
    return {
        "has_leftovers": count > 0,
        "dir_name": "_originals",
        "count": count,
        "total_bytes": total_bytes,
    }


@router.delete("/{library_id}", status_code=204)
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
        try:
            os.remove(thumbnail_path(f.id))
        except FileNotFoundError:
            pass
        clear_thumbnail_failed_marker(f.id)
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
            try:
                os.remove(thumbnail_path(f.id))
            except FileNotFoundError:
                pass
            clear_thumbnail_failed_marker(f.id)
            db.delete(f)
        db.commit()

    if delete_leftovers:
        for dirpath, dirnames, _ in os.walk(lib_path):
            if os.path.basename(dirpath) == "_originals":
                shutil.rmtree(dirpath, ignore_errors=True)
                dirnames.clear()


@router.post("/{library_id}/scan", status_code=202)
async def trigger_scan(library_id: int, db: Session = Depends(get_db)):
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    if active_job_exists(db, library_id, JobType.SCAN):
        raise HTTPException(409, "A scan is already running for this library")
    await enqueue(None, scan_library, library_id)
    return {"message": "Scan queued"}


_BROWSE_SORT_KEYS = {
    "filename": lambda f: (f.filename or "").lower(),
    "extension": lambda f: (f.extension or "").lower(),
    "size": lambda f: f.size or 0,
    "duration": lambda f: f.duration or 0,
    "video_bitrate": lambda f: f.video_bitrate or 0,
    "created_at": lambda f: f.created_at or "",
    "file_date": lambda f: f.file_date or 0,
    "file_mtime": lambda f: f.file_mtime or 0,
}


@router.get("/{library_id}/browse", response_model=BrowseResponse)
def browse_library(
    library_id: int,
    path: str = Query("", description="Subdirectory path relative to the library root"),
    status: str | None = Query(None),
    sort_by: str = Query("filename"),
    sort_dir: str = Query("asc"),
    db: Session = Depends(get_db),
):
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")

    base = lib.path.rstrip("/")
    current = f"{base}/{path}".rstrip("/") if path else base
    prefix = current + "/"

    # `startswith(autoescape=True)`, not LIKE: `_` and `%` in a folder name are wildcards in LIKE.
    q = db.query(File).filter(
        File.library_id == library_id, File.path.startswith(prefix, autoescape=True)
    )
    if status:
        q = q.filter(File.status == status)
    all_files = q.all()

    dirs: set[str] = set()
    direct_files: list[File] = []

    for f in all_files:
        rel = f.path[len(prefix) :]
        slash = rel.find("/")
        if slash == -1:
            direct_files.append(f)
        else:
            dirs.add(rel[:slash])

    def to_read(f: File) -> FileRead:
        return FileRead(
            id=f.id,
            library_id=f.library_id,
            path=f.path,
            filename=f.filename,
            size=f.size,
            duration=f.duration,
            codec_name=f.codec_name,
            video_bitrate=f.video_bitrate,
            status=f.status,
            scan_error=f.scan_error,
            scanned_at=f.scanned_at,
            transcoded_at=f.transcoded_at,
            created_at=f.created_at,
            has_thumbnail=os.path.exists(thumbnail_path(f.id)),
            file_width=f.file_width,
            file_height=f.file_height,
            file_fps=f.file_fps,
            file_date=f.file_date,
            file_mtime=f.file_mtime,
        )

    sort_key = _BROWSE_SORT_KEYS.get(sort_by, _BROWSE_SORT_KEYS["filename"])
    sorted_files = sorted(direct_files, key=sort_key, reverse=(sort_dir == "desc"))

    return BrowseResponse(
        path=path,
        dirs=sorted(dirs),
        files=[to_read(f) for f in sorted_files],
    )


def _scope_or_400(lib: Library, folder: str | None, recurse: bool | None):
    try:
        return resolve_scope(lib.path, folder, recurse)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


@router.post("/{library_id}/phash-scan", status_code=202)
async def trigger_phash_scan(
    library_id: int,
    reset: bool = False,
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
            422, "Scan the library first to index its files before running pHash scan"
        )
    if active_job_exists(db, library_id, JobType.PHASH_SCAN):
        raise HTTPException(409, "A pHash scan is already running for this library")
    from app.services.phash_scanner import scan_phash_library

    job = Job(type=JobType.PHASH_SCAN, status=JobStatus.PENDING, library_id=library_id)
    db.add(job)
    db.commit()
    db.refresh(job)
    await enqueue(job.id, scan_phash_library, library_id, job.id, reset, scope)
    return {"job_id": job.id, "message": "pHash scan queued"}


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


@router.get("/{library_id}/duplicate-files", response_model=list[FileRead])
def get_duplicate_files(library_id: int, db: Session = Depends(get_db)):
    from app.models.file import FileStatus

    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")
    files = (
        db.query(File)
        .filter(
            File.library_id == library_id,
            File.status.in_([FileStatus.DONE, FileStatus.UNKNOWN]),
        )
        .order_by(File.filename)
        .all()
    )
    return [FileRead.model_validate(f) for f in files]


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


@router.get("/{library_id}/cleanup", response_model=list[FileRead])
def get_cleanup_files(
    library_id: int,
    db: Session = Depends(get_db),
):
    lib = db.get(Library, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")

    file_count = db.query(func.count(File.id)).filter(File.library_id == library_id).scalar()
    if file_count == 0:
        raise HTTPException(422, "Scan the library first to index files before using cleanup")

    files = db.query(File).filter(File.library_id == library_id).order_by(File.filename).all()

    return [
        FileRead(
            id=f.id,
            library_id=f.library_id,
            path=f.path,
            filename=f.filename,
            size=f.size,
            duration=f.duration,
            codec_name=f.codec_name,
            video_bitrate=f.video_bitrate,
            status=f.status,
            scan_error=f.scan_error,
            scanned_at=f.scanned_at,
            transcoded_at=f.transcoded_at,
            created_at=f.created_at,
            has_thumbnail=os.path.exists(thumbnail_path(f.id)),
            file_width=f.file_width,
            file_height=f.file_height,
            file_fps=f.file_fps,
            file_date=f.file_date,
            file_mtime=f.file_mtime,
        )
        for f in files
        if os.path.exists(f.path)
    ]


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
