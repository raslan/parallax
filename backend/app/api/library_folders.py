import contextlib
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import compat
from app.api.audio_libraries import delete_audio_library
from app.api.image_libraries import delete_image_library
from app.api.libraries import delete_library
from app.database import get_db
from app.models.job import Job, JobStatus, JobType
from app.models.library_folder import LibraryFolder
from app.services import folder_ops, measurements, originals_catalogue
from app.services import library_folders as svc
from app.services.scope import resolve_scope

router = APIRouter(prefix="/library-folders", tags=["library-folders"])


class LibraryRef(BaseModel):
    kind: Literal["video", "image", "audio"]
    id: int


class LibraryFolderRead(BaseModel):
    id: int
    name: str
    path: str
    libraries: list[LibraryRef]
    removed_kinds: list[Literal["video", "image", "audio"]] = []
    obs_media_start: str | None = None
    obs_audio_start: str | None = None


class LibraryFolderCreate(BaseModel):
    path: str
    kinds: Annotated[list[svc.Kind], Field(min_length=1)]
    name: str = ""


class LibraryFolderUpdate(BaseModel):
    name: str | None = None
    obs_media_start: str | None = None
    obs_audio_start: str | None = None


def _active(db: Session, folder_id: int) -> LibraryFolder:
    folder = db.get(LibraryFolder, folder_id)
    if not folder or folder.removed_at is not None:
        raise HTTPException(404, "Folder not found")
    return folder


def _read(folder: LibraryFolder, db: Session) -> LibraryFolderRead:
    return LibraryFolderRead(
        id=folder.id,
        name=folder.name,
        path=folder.path,
        libraries=[LibraryRef.model_validate(lib) for lib in svc.folder_libraries(db, folder)],
        removed_kinds=[k for k in svc.KINDS if k in (folder.removed_kinds or "").split(",")],
        obs_media_start=folder.obs_media_start,
        obs_audio_start=folder.obs_audio_start,
    )


@router.get("", response_model=list[LibraryFolderRead])
def list_library_folders(removed: bool = False, db: Session = Depends(get_db)):
    """Every added folder with the video, image and audio libraries it holds, or with `removed`
    the folders that were removed but kept, waiting for Restore."""
    folders = svc.removed_folders(db) if removed else svc.active_folders(db)
    return [_read(f, db) for f in folders]


class MediaCounts(BaseModel):
    video: int
    image: int
    audio: int


@router.get("/preview", response_model=MediaCounts)
def preview_library_folder(path: str):
    """Count the video, image and audio files under a folder, before it is added."""
    try:
        return svc.count_media(path)
    except svc.FolderInvalid as exc:
        raise HTTPException(400, str(exc)) from exc


@router.post("", response_model=LibraryFolderRead, status_code=201)
def create_library_folder(body: LibraryFolderCreate, db: Session = Depends(get_db)):
    """Add one folder as a library of each ticked type."""
    try:
        folder, created = svc.add_folder(db, body.path, body.kinds, body.name)
    except svc.FolderConflict as exc:
        raise HTTPException(409, str(exc)) from exc
    except svc.FolderInvalid as exc:
        raise HTTPException(400, str(exc)) from exc
    from app.services import fs_watcher

    for kind, library_id, path in created:
        fs_watcher.watch_library(library_id, path, kind=kind)
    compat.for_new_folder(folder.id, folder.path)
    return _read(folder, db)


@router.patch("/{folder_id}", response_model=LibraryFolderRead)
def update_library_folder(folder_id: int, body: LibraryFolderUpdate, db: Session = Depends(get_db)):
    """Rename a folder or set where Observatory starts inside it."""
    folder = _active(db, folder_id)
    try:
        svc.update_folder(db, folder, body.model_dump(exclude_unset=True))
    except svc.FolderInvalid as exc:
        raise HTTPException(400, str(exc)) from exc
    return _read(folder, db)


class KindLeftovers(BaseModel):
    kind: Literal["video", "image", "audio"]
    dir_name: str
    count: int
    total_bytes: int


@router.get("/{folder_id}/leftovers", response_model=list[KindLeftovers])
def library_folder_leftovers(folder_id: int, db: Session = Depends(get_db)):
    """The originals kept for each library of the folder; only kinds that have some are listed."""
    folder = _active(db, folder_id)
    found = []
    for lib in svc.folder_libraries(db, folder):
        info = originals_catalogue.leftovers(db, lib["kind"], folder.path)
        if info["has_leftovers"]:
            found.append(
                KindLeftovers(
                    kind=lib["kind"], **{k: info[k] for k in ("dir_name", "count", "total_bytes")}
                )
            )
    return found


_DELETE = {
    "video": delete_library,
    "image": delete_image_library,
    "audio": delete_audio_library,
}


@router.delete("/{folder_id}", status_code=204)
def remove_library_folder(
    folder_id: int,
    keep: bool = False,
    delete_leftovers: bool = False,
    db: Session = Depends(get_db),
):
    """Remove the folder's libraries and their records, thumbnails and caches; the media files are
    never touched. With `keep` the folder is remembered as removed so Restore brings it back."""
    folder = _active(db, folder_id)
    folder_ops.cancel_merges(db, folder.id)
    libs = svc.folder_libraries(db, folder)
    paths = folder_ops.library_folder_paths(db, folder)
    for lib in libs:
        _DELETE[lib["kind"]](lib["id"], delete_leftovers, db)
    if keep:
        svc.mark_removed(db, folder, [lib["kind"] for lib in libs])
    else:
        svc.forget_folder(db, folder)
    folder_ops.drop_journal_touching(db, paths)


@router.post("/{folder_id}/restore", response_model=LibraryFolderRead)
def restore_library_folder(folder_id: int, db: Session = Depends(get_db)):
    """Bring a removed folder back as a library of each type it had; the page then scans it."""
    folder = db.get(LibraryFolder, folder_id)
    if not folder or folder.removed_at is None:
        raise HTTPException(404, "Folder not found")
    kinds: list[svc.Kind] = [k for k in svc.KINDS if k in (folder.removed_kinds or "").split(",")]
    if not kinds:
        with contextlib.suppress(svc.FolderInvalid):
            counts = svc.count_media(folder.path)
            kinds = [k for k in svc.KINDS if counts[k] > 0]
    if not kinds:
        raise HTTPException(400, "This folder has no media left to restore")
    try:
        folder, created = svc.add_folder(db, folder.path, kinds, folder.name)
    except svc.FolderConflict as exc:
        raise HTTPException(409, str(exc)) from exc
    except svc.FolderInvalid as exc:
        raise HTTPException(400, str(exc)) from exc
    from app.services import fs_watcher

    for kind, library_id, path in created:
        fs_watcher.watch_library(library_id, path, kind=kind)
    compat.for_new_folder(folder.id, folder.path)
    return _read(folder, db)


@router.delete("/{folder_id}/data", status_code=204)
def forget_removed_library_folder(folder_id: int, db: Session = Depends(get_db)):
    """Forget a removed folder for good. A folder still in use is refused."""
    folder = db.get(LibraryFolder, folder_id)
    if not folder:
        raise HTTPException(404, "Folder not found")
    if folder.removed_at is None:
        raise HTTPException(409, "This folder is not removed")
    svc.forget_folder(db, folder)


_MEASURE_JOBS = {
    "video": [JobType.DUPLICATES, JobType.THUMBNAIL_WARM],
    "image": [JobType.IMAGE_DUPLICATES, JobType.IMAGE_CONTENT_SCAN, JobType.THUMBNAIL_WARM],
    "audio": [JobType.AUDIO_DUPLICATES],
}


@router.delete("/{folder_id}/measurements/{name}", status_code=204)
def delete_folder_measurement(
    folder_id: int,
    name: str,
    kind: Literal["video", "image", "audio"],
    folder: str | None = None,
    recurse: bool | None = None,
    db: Session = Depends(get_db),
):
    """Forget one computed measurement (a hash, fingerprint or detection) for the files of one
    type, in the whole library or a folder of it. It can be computed again; the files stay."""
    parent = _active(db, folder_id)
    lib = next((lib for lib in svc.folder_libraries(db, parent) if lib["kind"] == kind), None)
    if lib is None or not measurements.is_known(kind, name):
        raise HTTPException(404, "No such measurement for this folder")
    try:
        scope = resolve_scope(parent.path, folder, recurse)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    busy = (
        db.query(Job.id)
        .filter(
            Job.library_id == lib["id"],
            Job.type.in_(_MEASURE_JOBS[kind]),
            Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING]),
        )
        .first()
    )
    if busy:
        raise HTTPException(409, "A job is working on these files. Wait for it to finish.")
    measurements.clear_measurement(db, kind, lib["id"], name, scope)
