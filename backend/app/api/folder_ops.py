from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.library_folder import LibraryFolder
from app.services import folder_ops

router = APIRouter(prefix="/library-folders", tags=["library-folders"])


async def folder_op_error_handler(_: Request, exc: folder_ops.FolderOpError) -> JSONResponse:
    return JSONResponse({"detail": str(exc), "code": exc.code}, status_code=exc.status)


class FolderRename(BaseModel):
    path: str
    name: str


class FolderPath(BaseModel):
    path: str


@router.post("/{folder_id}/rename-folder", response_model=FolderPath)
def rename_folder(folder_id: int, body: FolderRename, db: Session = Depends(get_db)):
    """Rename a folder inside a library on disk, keeping its records, favorites and settings.
    `path` is relative to the library folder; the answer is the folder's new relative path."""
    folder = db.get(LibraryFolder, folder_id)
    if not folder or folder.removed_at is not None:
        raise folder_ops.FolderOpError(404, "not_found", "Folder not found")
    return FolderPath(path=folder_ops.rename_folder(db, folder, body.path, body.name))
