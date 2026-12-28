import contextlib
import dataclasses
import os
import shutil

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy.orm import Session

from app.api.utils import (
    batch_paths,
    cached_folder,
    check_batch,
    folder_files,
    media_response,
    sandboxed_file,
    saved_root,
    thumbnail_response,
    video_only,
)
from app.database import get_db
from app.models.settings import get_setting, set_setting
from app.schemas import (
    OrganizeDeleteBody,
    OrganizeDeleteFolderBody,
    OrganizeDeleteResult,
    OrganizeDetailsBody,
    OrganizeDetailsResult,
    OrganizeFile,
    OrganizeFolder,
    OrganizeFolders,
    OrganizeMoveBody,
    OrganizeMoveResult,
    OrganizeMoveToFolderBody,
    OrganizeRenameBody,
    OrganizeRenameFolderBody,
    OrganizeRenameFolderResult,
    OrganizeRenameResult,
    OrganizeRoot,
    OrganizeRootBody,
    OrganizeScanState,
    OrganizeStreamBody,
    OrganizeTagPlan,
    OrganizeTagResult,
    OrganizeTagsApplyBody,
    OrganizeTagsApplyResult,
    OrganizeTagsBody,
    OrganizeTagsPlanBody,
    OrganizeTagsPlanResult,
    OrganizeTagsResult,
)
from app.services import (
    media_serve_common,
    organize_files,
    organize_scan,
    organize_tag_plan,
    organize_tag_sync,
    organize_tag_write,
    organize_tags,
    stream_cache,
)
from app.services.sandbox_common import (
    DeleteFailed,
    FolderNotEmpty,
    InvalidPath,
    OutsideRoot,
    PathNotFound,
    SandboxError,
    kind_of,
    resolve_inside,
    validate_root,
)

router = APIRouter(prefix="/organize", tags=["organize"])

_ROOT_KEY = "organize_root"


def get_root(db: Session) -> str:
    return saved_root(db, _ROOT_KEY)


# The one place a sandbox refusal becomes an HTTP status (CODE_CONVENTIONS B3):
# registered app-wide in main.py, so no route maps SandboxError by hand.
_SANDBOX_STATUS: dict[type[SandboxError], int] = {
    InvalidPath: 400,
    OutsideRoot: 403,
    PathNotFound: 404,
    FolderNotEmpty: 409,
    DeleteFailed: 500,
}


def sandbox_error_handler(request: Request | None, exc: SandboxError) -> JSONResponse:
    """``SandboxError`` -> its status + ``{"detail": message}`` (HTTPException's shape)."""
    status = next((s for cls, s in _SANDBOX_STATUS.items() if isinstance(exc, cls)), 500)
    return JSONResponse({"detail": str(exc)}, status_code=status)


@router.get("/root", response_model=OrganizeRoot)
def read_root(db: Session = Depends(get_db)):
    return OrganizeRoot(root=get_setting(db, _ROOT_KEY, "") or None)


@router.put("/root", response_model=OrganizeRoot)
def write_root(body: OrganizeRootBody, db: Session = Depends(get_db)):
    root = validate_root(body.path)
    set_setting(db, _ROOT_KEY, root)
    organize_scan.invalidate()
    return OrganizeRoot(root=root)


@router.post("/scan", response_model=OrganizeScanState)
def start_scan(force: bool = False, db: Session = Depends(get_db)):
    """Scan the root. Without ``force`` a finished scan of the same root stays readable
    until this one replaces it (``refreshing``)."""
    organize_scan.start_scan(get_root(db), force=force)
    return organize_scan.scan_state()


@router.get("/scan", response_model=OrganizeScanState)
def read_scan(db: Session = Depends(get_db)):
    get_root(db)
    return organize_scan.scan_state()


@router.get("/folder", response_model=OrganizeFolder)
def read_folder(path: str, db: Session = Depends(get_db)):
    root = get_root(db)
    real = resolve_inside(root, path)
    return OrganizeFolder(**cached_folder(organize_scan.organize_tree, root, real))


@router.get("/folders", response_model=OrganizeFolders)
def read_folders(db: Session = Depends(get_db)):
    """Every folder below the root, from the last scan."""
    root = get_root(db)
    cached_folder(organize_scan.organize_tree, root, root)
    return OrganizeFolders(root=root, folders=organize_scan.organize_tree.folder_paths() or [])


# Every route here is a plain ``def``: FastAPI runs it in the threadpool, so the
# settings query, isdir/realpath/lstat and the service calls (any of which can hang
# on a stale network mount) never block the event loop. ``get_root`` closes the
# session before any filesystem work so no pooled connection is held across slow I/O
# (``write_root`` runs validate_root before its first query, so it holds none either).


@router.get("/files", response_model=list[OrganizeFile])
def read_files(path: str, db: Session = Depends(get_db)):
    root = get_root(db)
    return folder_files(resolve_inside(root, path))


@router.post("/details", response_model=OrganizeDetailsResult)
def read_details(body: OrganizeDetailsBody, db: Session = Depends(get_db)):
    check_batch(body.paths)
    paths = batch_paths(get_root(db), body.paths)
    return OrganizeDetailsResult(details=organize_files.get_details(paths))


@router.post("/tags", response_model=OrganizeTagsResult)
def read_tags(body: OrganizeTagsBody, db: Session = Depends(get_db)):
    """Embedded tags (title, description, artist, ...) of video, audio and image files."""
    check_batch(body.paths)
    if body.full and len(body.paths) > 1:
        raise HTTPException(400, "Full tags are read for one file at a time")
    root = get_root(db)
    paths = list(dict.fromkeys(body.paths))
    for p in paths:
        with contextlib.suppress(PathNotFound):  # a file that vanished just comes back null
            resolve_inside(root, p)
    return OrganizeTagsResult(tags=organize_tags.get_tags(paths, body.full))


@router.post("/tags/plan", response_model=OrganizeTagsPlanResult)
def plan_tags(body: OrganizeTagsPlanBody, db: Session = Depends(get_db)):
    """For each file: can its tags be written, how (in place or by rewriting a copy), why
    not, and how much free space a rewrite needs. The review step shows exactly this."""
    check_batch(body.paths)
    root = get_root(db)
    paths = list(dict.fromkeys(body.paths))
    for p in paths:
        with contextlib.suppress(PathNotFound):  # a vanished file is reported as not writable
            resolve_inside(root, p)
    plans = {p: OrganizeTagPlan(**dataclasses.asdict(organize_tag_plan.plan_one(p))) for p in paths}
    free: dict[str, int] = {}
    for folder in {os.path.dirname(p) for p in paths}:
        with contextlib.suppress(OSError):  # a folder that vanished has no free space to report
            free[folder] = shutil.disk_usage(folder).free
    return OrganizeTagsPlanResult(plans=plans, free_bytes=free)


@router.post("/tags/apply", response_model=OrganizeTagsApplyResult)
def apply_tags(body: OrganizeTagsApplyBody, db: Session = Depends(get_db)):
    """Write tag edits into files, one result per file. A file that cannot be written fails
    on its own; the rest still apply. Every edit was reviewed first in the page, and there is
    no undo: the original file is replaced once the result has been re-read and checked."""
    root = get_root(db)
    paths = [item.path for item in body.items]
    if len(set(paths)) != len(paths):
        raise HTTPException(400, "Each file can be named once per request")
    missing: set[str] = set()
    for p in paths:
        try:
            resolve_inside(root, p)  # 403/400 reject the whole request before anything is written
        except PathNotFound:
            missing.add(p)
    results: dict[str, OrganizeTagResult] = {}
    for item in body.items:
        if item.path in missing:
            results[item.path] = OrganizeTagResult(status="failed", message="File not found")
            continue
        done = organize_tag_write.apply_one(item.path, item.set)
        results[item.path] = OrganizeTagResult(status=done.status, message=done.message)
    organize_tag_sync.refresh_libraries([p for p, r in results.items() if r.status == "written"])
    return OrganizeTagsApplyResult(results=results)


def _servable(db: Session, path: str) -> str:
    """Root check (frees the DB session) + sandbox + regular-file check. Returns the real path."""
    return sandboxed_file(get_root(db), path)


@router.get("/thumbnail")
def read_thumbnail(path: str, db: Session = Depends(get_db)):
    # _servable closes the session: none is held during generation
    return thumbnail_response(_servable(db, path))


@router.get("/file")
def read_file(path: str, db: Session = Depends(get_db)):
    """A photo, video or audio file in the Organize folder, with Range support. HEIC and HEIF
    photos are sent as a JPEG copy. Ogg Opus, and an MP3 or raw AAC file that states no
    length, are sent as a copy of the same audio, not re-encoded, so that the length is right
    and seeking works."""
    return media_response(_servable(db, path))


@router.get("/audio")
def read_audio(path: str, db: Session = Depends(get_db)):
    real = _servable(db, path)
    if kind_of(real) != "audio" or media_serve_common.is_native_audio(real):
        raise HTTPException(400, "Not a non-native audio file")
    return StreamingResponse(
        media_serve_common.stream_audio_mp3(real),
        media_type="audio/mpeg",
        headers={"Cache-Control": "no-store"},
    )


def _streamable(db: Session, path: str) -> str:
    return video_only(_servable(db, path))


@router.post("/stream/prepare")
def organize_stream_prepare(body: OrganizeStreamBody, db: Session = Depends(get_db)):
    """Sandboxed twin of ``POST /stream/prepare`` (same response). The HLS playlist and
    segments it points at (``/stream/hls/{sid}/…``) are keyed by the opaque session id
    of a file that already passed this sandbox, so they need no Organize twin."""
    return stream_cache.start_prepare(_streamable(db, body.path), body.plays_hev1)


@router.get("/stream/prepare-status")
def organize_stream_status(path: str, db: Session = Depends(get_db), plays_hev1: bool = True):
    """Sandboxed twin of ``GET /stream/prepare-status`` (same response)."""
    return stream_cache.needs_prepare(_streamable(db, path), plays_hev1)


@router.post("/delete", response_model=OrganizeDeleteResult)
def delete_files(body: OrganizeDeleteBody, db: Session = Depends(get_db)):
    root = get_root(db)
    return organize_files.delete_files(root, body.paths)


@router.post("/move-to-subfolder", response_model=OrganizeMoveResult)
def move_to_subfolder(body: OrganizeMoveBody, db: Session = Depends(get_db)):
    root = get_root(db)
    return organize_files.move_to_subfolder(root, body.folder, body.paths, body.name)


@router.post("/move-to-folder", response_model=OrganizeMoveResult)
def move_to_folder(body: OrganizeMoveToFolderBody, db: Session = Depends(get_db)):
    root = get_root(db)
    return organize_files.move_to_folder(root, body.folder, body.paths, body.destination)


@router.post("/rename", response_model=OrganizeRenameResult)
def rename_files(body: OrganizeRenameBody, db: Session = Depends(get_db)):
    root = get_root(db)
    items = [(i.path, i.name) for i in body.items]
    return organize_files.rename_files(root, body.folder, items)


@router.post("/rename-folder", response_model=OrganizeRenameFolderResult)
def rename_folder(body: OrganizeRenameFolderBody, db: Session = Depends(get_db)):
    root = get_root(db)
    return {"path": organize_files.rename_folder(root, body.path, body.name)}


@router.post("/delete-folder", status_code=204)
def delete_folder(body: OrganizeDeleteFolderBody, db: Session = Depends(get_db)):
    organize_files.delete_folder(get_root(db), body.path, body.only_if_empty)
