from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.library_folder import LibraryFolder
from app.services import catalogue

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
