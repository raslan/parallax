from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.library_folder import LibraryFolder
from app.services import library_folders as svc

router = APIRouter(prefix="/library-folders", tags=["library-folders"])


class LibraryRef(BaseModel):
    kind: Literal["video", "image", "audio"]
    id: int


class LibraryFolderRead(BaseModel):
    id: int
    name: str
    path: str
    libraries: list[LibraryRef]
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


def _read(folder: LibraryFolder, db: Session) -> LibraryFolderRead:
    return LibraryFolderRead(
        id=folder.id,
        name=folder.name,
        path=folder.path,
        libraries=[LibraryRef.model_validate(lib) for lib in svc.folder_libraries(db, folder)],
        obs_media_start=folder.obs_media_start,
        obs_audio_start=folder.obs_audio_start,
    )


@router.get("", response_model=list[LibraryFolderRead])
def list_library_folders(db: Session = Depends(get_db)):
    """Every added folder with the video, image and audio libraries it holds."""
    folders = db.query(LibraryFolder).order_by(LibraryFolder.created_at, LibraryFolder.id).all()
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
    return _read(folder, db)


@router.patch("/{folder_id}", response_model=LibraryFolderRead)
def update_library_folder(folder_id: int, body: LibraryFolderUpdate, db: Session = Depends(get_db)):
    """Rename a folder or set where Observatory starts inside it."""
    folder = db.get(LibraryFolder, folder_id)
    if not folder:
        raise HTTPException(404, "Folder not found")
    try:
        svc.update_folder(db, folder, body.model_dump(exclude_unset=True))
    except svc.FolderInvalid as exc:
        raise HTTPException(400, str(exc)) from exc
    return _read(folder, db)
