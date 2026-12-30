import os
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.database import SessionLocal
from app.models.audio_file import AudioFile
from app.models.file import File
from app.models.image import ImageFile
from app.services.file_details import read_details
from app.services.job_files import Kind

router = APIRouter(prefix="/file-details", tags=["file-details"])

_MODELS = {"video": File, "audio": AudioFile, "image": ImageFile}


class ToolAnswer(BaseModel):
    data: Any = None
    error: str | None = None


class FileDetails(BaseModel):
    path: str
    tools: dict[str, ToolAnswer]


@router.get("/{kind}/{file_id}", response_model=FileDetails, summary="Read a file's details")
def get_file_details(kind: Kind, file_id: int):
    """Everything ffprobe, exiftool and mkvmerge say about the file, read from the disk on each
    call. A tool that cannot answer has an `error`, and the others still answer."""
    db = SessionLocal()
    try:
        row = db.get(_MODELS[kind], file_id)
        path = row.path if row else None
    finally:
        db.close()
    if path is None or not os.path.isfile(path):
        raise HTTPException(404, "File not found")
    return {"path": path, "tools": read_details(path, kind)}
