"""Originals: the backups of every media kind, one set of routes."""

from functools import partial
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.database import SessionLocal, get_db
from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.file import File
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.models.original import Backup
from app.services import originals, originals_catalogue
from app.services.audio_scanner import rescan_audio_file
from app.services.originals_catalogue import Kind, refresh_images, refresh_rows
from app.services.scanner import rescan_file

router = APIRouter(prefix="/originals", tags=["originals"])

KindName = Literal["video", "audio", "image"]

KINDS: dict[str, Kind] = {
    "video": Kind(
        "video", Library, partial(refresh_rows, File, rescan_file, "transcoded_at", False)
    ),
    "audio": Kind(
        "audio",
        AudioLibrary,
        partial(refresh_rows, AudioFile, rescan_audio_file, "compressed_at", True),
    ),
    "image": Kind("image", ImageLibrary, refresh_images),
}


class OriginalEntry(BaseModel):
    id: int | None  # None: a file in `_originals/` with no record
    path: str
    original_path: str | None
    filename: str
    library_id: int
    library_name: str
    original_size: int
    replaced: bool  # a job wrote a file in its place (rather than it being removed)
    current_path: str | None
    current_size: int | None
    savings_bytes: int | None  # negative means the transcode made it larger
    missing: bool
    live: bool  # a Live Photo, whose clip is kept and restored with it


class RestoreFailure(BaseModel):
    id: int
    name: str
    error: str


class NameTakenItem(BaseModel):
    id: int
    name: str
    suggestion: str


class RestoreBatchResult(BaseModel):
    restored: int
    failed: list[RestoreFailure]
    taken: list[NameTakenItem]


class OriginalsSummary(BaseModel):
    entries: list[OriginalEntry]
    total_original_bytes: int
    total_current_bytes: int
    total_savings_bytes: int


class RestoreRequest(BaseModel):
    numbered: bool = False


class RestoreBatchRequest(BaseModel):
    ids: list[int]
    numbered: bool = False


class UnrecordedRequest(BaseModel):
    kind: KindName
    path: str


def _record(db: Session, record_id: int) -> Backup:
    record = db.get(Backup, record_id)
    if record is None or record.kind not in KINDS:
        raise HTTPException(404, "Backup not found")
    return record


@router.get("", response_model=OriginalsSummary)
def list_originals(kind: KindName, library_id: int | None = None, db: Session = Depends(get_db)):
    if library_id is not None and db.get(KINDS[kind].library_model, library_id) is None:
        raise HTTPException(404, "Library not found")
    return originals_catalogue.listing(KINDS[kind], db, library_id)


@router.post("/restore-batch", response_model=RestoreBatchResult)
def restore_originals_batch(
    body: RestoreBatchRequest, kind: KindName, db: Session = Depends(get_db)
):
    return originals_catalogue.restore_batch(KINDS[kind], db, body.ids, body.numbered)


@router.post("/{record_id}/restore", status_code=200)
def restore_original(record_id: int, body: RestoreRequest, db: Session = Depends(get_db)):
    """Put a backup back. A 409 for a name in use carries the free name to offer."""
    record = _record(db, record_id)
    try:
        path = originals_catalogue.restore(KINDS[record.kind], db, record, body.numbered)
    except originals.NameTaken as taken:
        raise HTTPException(409, {"name": taken.name, "suggestion": taken.suggestion}) from taken
    except originals.Missing as missing:
        raise HTTPException(404, f"The backup file is missing: {missing}") from missing
    except originals.Changed as changed:
        raise HTTPException(409, f"The backup file has changed: {changed}") from changed
    return {"message": "Restored", "path": path}


@router.get("/{record_id}/thumbnail", summary="A thumbnail of a video or image original")
async def get_thumbnail(record_id: int):
    # No Depends(get_db): generation blocks, so no connection is held across it.
    with SessionLocal() as db:
        record = _record(db, record_id)
        kind, source = record.kind, record.backup_path
    thumb = await run_in_threadpool(originals_catalogue.thumbnail, kind, record_id, source)
    if thumb is None:
        raise HTTPException(404, "Thumbnail not available")
    return FileResponse(thumb, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.delete("/unrecorded", status_code=204)
def delete_unrecorded(body: UnrecordedRequest, db: Session = Depends(get_db)):
    if not originals_catalogue.delete_stray(KINDS[body.kind], db, body.path):
        raise HTTPException(404, "File not found")


@router.delete("/library/{library_id}", status_code=204)
def delete_library_originals(library_id: int, kind: KindName, db: Session = Depends(get_db)):
    library = db.get(KINDS[kind].library_model, library_id)
    if library is None:
        raise HTTPException(404, "Library not found")
    originals_catalogue.delete_under(db, kind, library.path)


@router.delete("/{record_id}", status_code=204)
def delete_original(record_id: int, db: Session = Depends(get_db)):
    originals.delete(db, _record(db, record_id))
