from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.library_folder import LibraryFolder
from app.services import catalogue
from app.services.catalogue_heavy import HEAVY_FIELDS, heavy_rows

router = APIRouter(prefix="/catalogue", tags=["catalogue"])


class CatalogueRow(BaseModel):
    """Null fields are omitted from the response."""

    id: int
    kind: Literal["video", "image", "audio"]
    library_id: int
    rel_path: str
    name: str
    size: int | None = None
    mtime: float | None = None
    added_at: str | None = None
    taken_at: float | None = None
    width: int | None = None
    height: int | None = None
    duration: float | None = None
    orientation: int | None = None
    live_clip: str | None = None
    codec: str | None = None
    bitrate: int | None = None
    fps: float | None = None
    # Video files: their audio tracks. A track with no language is "".
    audio_count: int | None = None
    audio_langs: list[str] | None = None
    audio_codecs: list[str] | None = None
    # Video files: the languages of the subtitles inside the file.
    sub_langs: list[str] | None = None
    # Of an audio file, or of the audio track of a video that has the most.
    channels: int | None = None
    sample_rate: int | None = None
    status: str | None = None
    scanned: bool | None = None
    camera: str | None = None
    scan_error: bool | None = None
    disk_rel_path: str | None = None
    has_thumbnail: bool = False
    has: list[str]
    missing: list[str]


# Rows go out as plain dicts: validating 100,000 rows through the model costs seconds.
@router.get(
    "",
    response_model=None,
    responses={200: {"model": list[CatalogueRow]}},
)
def get_catalogue(
    folder_id: int,
    kind: Literal["video", "image", "audio"] | None = Query(None),
    db: Session = Depends(get_db),
):
    """One slim row per file in a folder's libraries, with which measurements it has or lacks."""
    folder = db.get(LibraryFolder, folder_id)
    if not folder:
        raise HTTPException(404, "Folder not found")
    return JSONResponse(catalogue.rows_for(db, folder, kind))


@router.get("/heavy", response_model=None)
def get_catalogue_heavy(
    folder_id: int,
    kind: Literal["video", "image", "audio"],
    fields: str,
    folder: str | None = None,
    recurse: bool | None = None,
    db: Session = Depends(get_db),
):
    """Per-file values too big for the slim rows, for the asked fields only and one folder scope.

    `fields` is comma separated. Files lacking a value leave it out. Join to the slim rows by `id`.
    """
    parent = db.get(LibraryFolder, folder_id)
    if not parent:
        raise HTTPException(404, "Folder not found")
    asked = [f for f in fields.split(",") if f]
    unknown = [f for f in asked if f not in HEAVY_FIELDS[kind]]
    if unknown:
        raise HTTPException(422, f"Unknown field for {kind}: {', '.join(unknown)}")
    try:
        rows = heavy_rows(db, parent, kind, asked, folder, recurse)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    return JSONResponse(rows)
