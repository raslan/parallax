import os

from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import queue
from app.database import get_db
from app.models.library_folder import LibraryFolder
from app.services import folder_merge, folder_merge_job, folder_ops

router = APIRouter(prefix="/library-folders", tags=["library-folders"])


async def folder_op_error_handler(_: Request, exc: folder_ops.FolderOpError) -> JSONResponse:
    return JSONResponse({"detail": str(exc), "code": exc.code}, status_code=exc.status)


class FolderRename(BaseModel):
    path: str
    name: str


class FolderPath(BaseModel):
    path: str


class FolderList(BaseModel):
    folders: list[str]


class FolderMerge(BaseModel):
    source: str
    dest: str


class MergePreview(BaseModel):
    files: int
    renamed: int
    copies: bool


class MergeStarted(BaseModel):
    job_id: int | None


def _folder(db: Session, folder_id: int) -> LibraryFolder:
    folder = db.get(LibraryFolder, folder_id)
    if not folder or folder.removed_at is not None:
        raise folder_ops.FolderOpError(404, "not_found", "Folder not found")
    return folder


@router.get("/{folder_id}/folders", response_model=FolderList)
def list_folders(folder_id: int, db: Session = Depends(get_db)):
    """Every folder inside a library folder, as relative paths. Hidden folders, backup folders
    and links are left out."""
    root = _folder(db, folder_id).path
    if not os.path.isdir(root):
        raise folder_ops.FolderOpError(404, "not_found", "That folder does not exist")
    return FolderList(folders=folder_merge.list_folders(root))


@router.get("/{folder_id}/merge-preview", response_model=MergePreview)
def merge_preview(folder_id: int, source: str, dest: str, db: Session = Depends(get_db)):
    """What merging `source` into `dest` would do, without changing anything: how many files
    move, how many get a new name, and whether they have to be copied between drives."""
    plan = folder_ops.preview_merge(db, _folder(db, folder_id), source, dest)
    return MergePreview(files=len(plan.moves), renamed=plan.renamed, copies=plan.copies)


@router.post("/{folder_id}/merge-folder", response_model=MergeStarted)
async def merge_folder(folder_id: int, body: FolderMerge, db: Session = Depends(get_db)):
    """Move everything in one folder into another, keeping records, favorites and settings.
    Nothing is overwritten: a taken name gets a number. Files on the same drive move at once and
    `job_id` is null; otherwise a job copies them and `job_id` names it."""

    def merge() -> int | None:
        folder = _folder(db, folder_id)
        plan = folder_ops.merge_folders(db, folder, body.source, body.dest)
        if not plan.copies:
            return None
        return folder_ops.queue_merge(db, folder, body.source, body.dest)

    job_id = await run_in_threadpool(merge)
    if job_id is not None:
        await queue.enqueue(job_id, folder_merge_job.run_merge_job, job_id)
    return MergeStarted(job_id=job_id)


@router.post("/{folder_id}/rename-folder", response_model=FolderPath)
def rename_folder(folder_id: int, body: FolderRename, db: Session = Depends(get_db)):
    """Rename a folder inside a library on disk, keeping its records, favorites and settings.
    `path` is relative to the library folder; the answer is the folder's new relative path."""
    folder = _folder(db, folder_id)
    return FolderPath(path=folder_ops.rename_folder(db, folder, body.path, body.name))
