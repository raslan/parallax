"""Observatory: the catalogue of the chosen folder, plus your favorites, names and covers.

Reads answer from Observatory's own database (`DATA_DIR/observatory.db`); the files themselves
are never changed. Plain `def` routes run in the threadpool; the two that queue a scan are
`async` because the job queue is, and do their blocking work in `run_in_threadpool`.
"""

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.observatory_db import get_obs_db
from app.schemas import (
    ObsAliasBody,
    ObsCoverBody,
    ObsEntryOut,
    ObsFavoriteBody,
    ObsFavoriteOut,
    ObsFolderOut,
    ObsFolderView,
    ObsRootBody,
    ObsRootChanged,
    ObsRootOut,
    ObsScanStarted,
    ObsSearchResult,
)
from app.services import observatory_catalogue as cat
from app.services import observatory_user_data as ud
from app.services.observatory_scan_job import (
    ScanAlreadyActive,
    create_scan_job,
    queue_scan,
    scan_active,
)
from app.services.sandbox_common import validate_root

router = APIRouter(prefix="/observatory", tags=["observatory"])

Kind = Literal["video", "image", "audio"]


def observatory_error_handler(
    request: Request | None, exc: cat.CatalogueError | ud.InvalidRelPath | ScanAlreadyActive
) -> JSONResponse:
    """The one place Observatory's typed errors become a status + `{"detail": message}`, plus a
    `code` where one status has two causes (409: `needs_confirm`, `scan_active`)."""
    if isinstance(exc, cat.CatalogueError):
        status = exc.status
    elif isinstance(exc, ScanAlreadyActive):
        status = 409
    else:
        status = 400
    body = {"detail": str(exc)}
    if getattr(exc, "code", None):
        body["code"] = exc.code
    return JSONResponse(body, status_code=status)


OBSERVATORY_ERRORS = (cat.CatalogueError, ud.InvalidRelPath, ScanAlreadyActive)


@router.get("/root", response_model=ObsRootOut, summary="The chosen folder and its last scan")
def read_root(db: Session = Depends(get_obs_db), main: Session = Depends(get_db)):
    return cat.root_state(db, scan_active(main))


@router.put("/root", response_model=ObsRootChanged, summary="Choose the Observatory folder")
async def write_root(
    body: ObsRootBody, db: Session = Depends(get_obs_db), main: Session = Depends(get_db)
):
    """Choose the folder to browse and scan it. A different folder rebuilds the file list but
    keeps your favorites, names and covers; once any exist it needs `confirm`."""

    def prepare() -> ObsRootChanged:
        new_root = validate_root(body.path)
        job_id = None
        if cat.change_root(db, new_root, body.confirm, scan_active(main)):
            job_id = create_scan_job(main)
        state = cat.root_state(db, job_id is not None or scan_active(main))
        return ObsRootChanged(**state, job_id=job_id)

    # All blocking work (filesystem, both databases) runs in the threadpool; only the queue
    # put, which needs the event loop, happens here.
    result = await run_in_threadpool(prepare)
    if result.job_id is not None:
        await queue_scan(result.job_id, result.root)
    return result


@router.post("/scan", response_model=ObsScanStarted, summary="Rescan the chosen folder")
async def start_scan(db: Session = Depends(get_obs_db), main: Session = Depends(get_db)):
    def prepare() -> tuple[int, str]:
        root = cat.get_meta(db, "root")
        if root is None:
            raise cat.NoRoot("No folder chosen yet")
        return create_scan_job(main), root

    job_id, root = await run_in_threadpool(prepare)
    await queue_scan(job_id, root)
    return ObsScanStarted(job_id=job_id)


@router.get("/folder", response_model=ObsFolderView, summary="One folder: subfolders and files")
def read_folder(
    path: str = "",
    kind: Kind | None = None,
    sort: Literal["name", "date", "size"] = "name",
    db: Session = Depends(get_obs_db),
):
    return cat.folder_view(db, ud.normalize_rel(path), kind, sort)


@router.get("/search", response_model=ObsSearchResult, summary="Search folders and files by name")
def search(q: str = Query(default="", max_length=200), db: Session = Depends(get_obs_db)):
    return cat.search(db, q)


@router.get("/favorites", response_model=list[ObsEntryOut], summary="Your favorites, newest first")
def read_favorites(kind: Kind | None = None, db: Session = Depends(get_obs_db)):
    return cat.favorites(db, kind)


@router.get(
    "/favorites/folders",
    response_model=list[ObsFolderOut],
    summary="The folders that hold your favorites",
)
def read_favorite_folders(kind: Kind | None = None, db: Session = Depends(get_obs_db)):
    return cat.favorite_folders(db, kind)


@router.put("/favorites", response_model=ObsFavoriteOut, summary="Star or unstar a file")
def write_favorite(body: ObsFavoriteBody, db: Session = Depends(get_obs_db)):
    return ObsFavoriteOut(rel_path=cat.set_favorite(db, body.path, body.on), favorite=body.on)


@router.put("/aliases", response_model=ObsFolderOut, summary="Give a folder a display name")
def write_alias(body: ObsAliasBody, db: Session = Depends(get_obs_db)):
    """Only the name Observatory shows; the folder on disk is never renamed. Blank clears it."""
    return cat.set_alias(db, body.folder, body.name)


@router.put("/covers", response_model=ObsFolderOut, summary="Choose a folder's cover")
def write_cover(body: ObsCoverBody, db: Session = Depends(get_obs_db)):
    """Pick a photo or video from the folder or beneath it; a null path goes back to automatic."""
    return cat.set_cover(db, body.folder, body.path)
