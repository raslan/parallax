"""Observatory: the catalogue of the chosen folder, plus your favorites, names and covers.

Reads answer from Observatory's own database (`DATA_DIR/observatory.db`); the files themselves
are never changed. Plain `def` routes run in the threadpool; the two that queue a scan are
`async` because the job queue is, and do their blocking work in `run_in_threadpool`.
"""

import os
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse, Response
from sqlalchemy.orm import Session

from app.api.utils import heif_jpeg_response
from app.database import get_db
from app.observatory_db import ObservatoryUnavailable, get_obs_db
from app.schemas import (
    ObsAliasBody,
    ObsCoverBody,
    ObsEntryOut,
    ObsFavoriteBody,
    ObsFavoriteOut,
    ObsFolderOut,
    ObsFolderView,
    ObsLiveClipsBody,
    ObsLiveClipsOut,
    ObsRootAddBody,
    ObsRootAdded,
    ObsRootBody,
    ObsRootChanged,
    ObsRootItem,
    ObsRootOut,
    ObsScanStarted,
    ObsSearchResult,
    ObsStreamBody,
)
from app.services import observatory_catalogue as cat
from app.services import observatory_files as files
from app.services import observatory_live as live
from app.services import observatory_user_data as ud
from app.services import stream_cache
from app.services.image_formats import is_heif
from app.services.observatory_peaks_job import peaks_state, queue_peaks
from app.services.observatory_roots import add_root, find_root, list_roots, scope_id
from app.services.observatory_scan_job import (
    ScanAlreadyActive,
    active_root_ids,
    create_scan_job,
    queue_scan,
    scan_active,
)
from app.services.sandbox_common import validate_root

router = APIRouter(prefix="/observatory", tags=["observatory"])

Kind = Literal["video", "image", "audio"]
# Every route but `/root` works on one folder: the first by position unless `root` names another.
RootId = Annotated[
    int | None,
    Query(description="Which folder to use (its id); the first one when left out."),
]


def _root_item(root, active: bool) -> ObsRootItem:
    return ObsRootItem(
        id=root.id,
        path=root.path,
        name=root.name,
        position=root.position,
        last_scan_at=root.last_scan_at,
        last_scan_status=root.last_scan_status,
        scan_active=active,
    )


def observatory_error_handler(
    request: Request | None,
    exc: cat.CatalogueError | ud.InvalidRelPath | ScanAlreadyActive | ObservatoryUnavailable,
) -> JSONResponse:
    """The one place Observatory's typed errors become a status + `{"detail": message}`, plus a
    `code` where one status has two causes (409: `needs_confirm`, `scan_active`)."""
    if isinstance(exc, cat.CatalogueError):
        status = exc.status
    elif isinstance(exc, ScanAlreadyActive):
        status = 409
    elif isinstance(exc, ObservatoryUnavailable):
        status = 503
    else:
        status = 400
    body = {"detail": str(exc)}
    if getattr(exc, "code", None):
        body["code"] = exc.code
    return JSONResponse(body, status_code=status)


OBSERVATORY_ERRORS = (
    cat.CatalogueError,
    ud.InvalidRelPath,
    ScanAlreadyActive,
    ObservatoryUnavailable,
)


@router.get("/roots", response_model=list[ObsRootItem], summary="Every Observatory folder")
def read_roots(db: Session = Depends(get_obs_db), main: Session = Depends(get_db)):
    active = active_root_ids(main)
    return [_root_item(r, r.id in active) for r in list_roots(db)]


@router.post("/roots", response_model=ObsRootAdded, summary="Add an Observatory folder")
async def add_root_route(
    body: ObsRootAddBody, db: Session = Depends(get_obs_db), main: Session = Depends(get_db)
):
    """Add another folder and scan it. A folder that is, holds or sits inside one already added
    is refused, since its files would be listed twice."""

    def prepare() -> tuple[ObsRootAdded, str]:
        root = add_root(db, validate_root(body.path), body.name)
        job_id = create_scan_job(main, root.id)
        item = _root_item(root, True)
        return ObsRootAdded(**item.model_dump(), job_id=job_id), root.path

    result, path = await run_in_threadpool(prepare)
    await queue_scan(result.job_id, result.id, path)
    return result


@router.get("/root", response_model=ObsRootOut, summary="The chosen folder and its last scan")
def read_root(db: Session = Depends(get_obs_db), main: Session = Depends(get_db)):
    """The first folder (the one the app shows today)."""
    root = find_root(db, None)
    return cat.root_state(db, root, root is not None and scan_active(main, root.id))


@router.put("/root", response_model=ObsRootChanged, summary="Choose the Observatory folder")
async def write_root(
    body: ObsRootBody, db: Session = Depends(get_obs_db), main: Session = Depends(get_db)
):
    """Choose the first folder to browse and scan it. A different folder rebuilds the file list
    but keeps your favorites, names and covers; once any exist it needs `confirm`."""

    def prepare() -> tuple[ObsRootChanged, tuple[int, str] | None]:
        new_root = validate_root(body.path)
        root = cat.change_root(db, new_root, body.confirm, lambda rid: scan_active(main, rid))
        job_id = create_scan_job(main, root.id) if root is not None else None
        current = find_root(db, None)
        busy = job_id is not None or (current is not None and scan_active(main, current.id))
        state = cat.root_state(db, current, busy)
        queued = (root.id, root.path) if root is not None else None
        return ObsRootChanged(**state, job_id=job_id), queued

    # All blocking work (filesystem, both databases) runs in the threadpool; only the queue
    # put, which needs the event loop, happens here.
    result, queued = await run_in_threadpool(prepare)
    if result.job_id is not None and queued is not None:
        await queue_scan(result.job_id, *queued)
    return result


@router.post("/scan", response_model=ObsScanStarted, summary="Rescan a folder")
async def start_scan(
    root: RootId = None, db: Session = Depends(get_obs_db), main: Session = Depends(get_db)
):
    def prepare() -> tuple[int, int, str]:
        found = find_root(db, root)
        if found is None:
            raise cat.NoRoot("No folder chosen yet")
        return create_scan_job(main, found.id), found.id, found.path

    job_id, root_id, path = await run_in_threadpool(prepare)
    await queue_scan(job_id, root_id, path)
    return ObsScanStarted(job_id=job_id)


_NO_SNIFF = {"X-Content-Type-Options": "nosniff"}
_NO_CACHE = {"Cache-Control": "no-store"}


@router.get("/file", summary="A file's bytes", response_class=FileResponse)
def read_file(
    path: str = Query(description="The file's path, relative to its folder."),
    root: RootId = None,
    db: Session = Depends(get_obs_db),
):
    """Serves a photo, video or audio file Observatory has listed, with Range support so a
    player can seek. Only listed media is served; anything else is refused. HEIC and HEIF
    photos are sent as a JPEG copy, which browsers can show. Audio a browser cannot play (WMA,
    AIFF and the like) is sent as an MP3 copy, made on the first request."""
    served = files.resolve(db, root, path)
    if is_heif(served.real):
        return heif_jpeg_response(served.real, {"Cache-Control": "no-store", **_NO_SNIFF})
    real, media_type = served.real, None
    if files.needs_audio_conversion(served):
        converted = files.audio_mp3_file(served)
        if converted is None:
            raise HTTPException(422, "Could not convert this audio file")
        real, media_type = converted, "audio/mpeg"
    ext = os.path.splitext(real)[1].lower()
    return FileResponse(
        real,
        media_type=media_type or files.MIME_TYPES.get(ext, "application/octet-stream"),
        headers={"Cache-Control": "no-store", "Content-Disposition": "inline", **_NO_SNIFF},
    )


@router.get("/thumbnail", summary="A small preview of a photo or video")
def read_thumbnail(
    request: Request,
    path: str = Query(description="The file's path, relative to its folder."),
    size: int = Query(default=files.DEFAULT_SIZE, description="Longest edge: 240, 480 or 960."),
    root: RootId = None,
    db: Session = Depends(get_obs_db),
):
    """A WebP preview (a video's frame about a tenth in). A file that cannot be decoded gets a
    plain grey placeholder (not cached by the browser) and is not tried again for a day."""
    files.check_size(size)
    served = files.resolve(db, root, path)  # the session is closed: none held while decoding
    made = files.thumbnail(served, size)
    if made is None:
        return Response(
            files.placeholder(), media_type="image/png", headers={"Cache-Control": "no-store"}
        )
    data, etag = made
    headers = {"ETag": etag, "Cache-Control": "private, max-age=86400"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    return Response(data, media_type="image/webp", headers=headers)


@router.get(
    "/peaks",
    summary="An audio file's waveform",
    response_class=Response,
    responses={
        200: {
            "content": {"application/octet-stream": {}},
            "description": "Exactly 1024 bytes, one 0 to 255 peak per slice of the file. "
            "A file that cannot be decoded gets 1024 zero bytes and `X-Peaks-Failed: 1`.",
        },
        202: {"description": "Being drawn; ask again after `Retry-After` seconds."},
    },
)
async def read_peaks(
    path: str = Query(description="The audio file's path, relative to its folder."),
    root: RootId = None,
    db: Session = Depends(get_obs_db),
    main: Session = Depends(get_db),
):
    """The waveform of a listed audio file. The first request starts a background job and
    answers 202; once it is done the same request returns the stored peaks. A changed file is
    drawn again."""
    state = await run_in_threadpool(peaks_state, db, main, root, path)
    if state.queue is not None:
        await queue_peaks(*state.queue)
    if state.data is None:
        return JSONResponse(
            {"status": "computing"}, status_code=202, headers={"Retry-After": "2", **_NO_CACHE}
        )
    if state.failed:
        return Response(
            state.data,
            media_type="application/octet-stream",
            headers={"X-Peaks-Failed": "1", **_NO_CACHE, **_NO_SNIFF},
        )
    return Response(
        state.data,
        media_type="application/octet-stream",
        headers={"Cache-Control": "private, max-age=3600", **_NO_SNIFF},
    )


@router.post("/stream/prepare", summary="Get a video ready to play")
def stream_prepare(body: ObsStreamBody, db: Session = Depends(get_obs_db)):
    """Starts (or reports) the preparation a video may need before it plays smoothly. Same
    response as the player's own prepare call."""
    return stream_cache.start_prepare(files.streamable(db, body.root, body.path))


@router.get("/stream/prepare-status", summary="Check on a video being prepared")
def stream_prepare_status(
    path: str = Query(description="The video's path, relative to its folder."),
    root: RootId = None,
    db: Session = Depends(get_obs_db),
):
    return stream_cache.needs_prepare(files.streamable(db, root, path))


@router.post("/live-clips", response_model=ObsLiveClipsOut, summary="Find the clips of Live Photos")
def live_clips(body: ObsLiveClipsBody, db: Session = Depends(get_obs_db)):
    """For each listed photo, the video clip that belongs to it (an iPhone Live Photo), or null.
    A clip is paired only when it is provable, and the files are only read. Clips are left out of
    the folder views and search, since the photo plays them."""
    keys = {path: ud.normalize_rel(path) for path in body.paths}
    found = live.pair_requested(db, body.root, sorted({k for k in keys.values() if k}))
    return ObsLiveClipsOut(clips={path: found.get(rel) for path, rel in keys.items()})


@router.get("/folder", response_model=ObsFolderView, summary="One folder: subfolders and files")
def read_folder(
    path: str = "",
    kind: Kind | None = None,
    sort: Literal["name", "extension", "size", "duration", "bitrate", "date", "added"] = "name",
    dir: Literal["asc", "desc"] | None = None,
    root: RootId = None,
    db: Session = Depends(get_obs_db),
):
    """`dir` defaults to the key's natural direction: name and extension A to Z, everything else
    largest, newest or longest first. A file with no value for the key stays last either way.
    Folders sort by name in that direction for `name` and `extension`, and stay A to Z for the
    other keys."""
    return cat.folder_view(
        db,
        scope_id(db, root),
        ud.normalize_rel(path),
        kind,
        sort,
        None if dir is None else dir == "desc",
    )


@router.get("/search", response_model=ObsSearchResult, summary="Search folders and files by name")
def search(
    q: str = Query(default="", max_length=200),
    root: RootId = None,
    db: Session = Depends(get_obs_db),
):
    """Searches one folder (the first unless `root` is given)."""
    return cat.search(db, scope_id(db, root), q)


@router.get("/favorites", response_model=list[ObsEntryOut], summary="Your favorites, newest first")
def read_favorites(
    kind: Kind | None = None, root: RootId = None, db: Session = Depends(get_obs_db)
):
    return cat.favorites(db, scope_id(db, root), kind)


@router.get(
    "/favorites/folders",
    response_model=list[ObsFolderOut],
    summary="The folders that hold your favorites",
)
def read_favorite_folders(
    kind: Kind | None = None, root: RootId = None, db: Session = Depends(get_obs_db)
):
    return cat.favorite_folders(db, scope_id(db, root), kind)


@router.put("/favorites", response_model=ObsFavoriteOut, summary="Star or unstar a file")
def write_favorite(body: ObsFavoriteBody, db: Session = Depends(get_obs_db)):
    rel = cat.set_favorite(db, scope_id(db, body.root), body.path, body.on)
    return ObsFavoriteOut(rel_path=rel, favorite=body.on)


@router.put("/aliases", response_model=ObsFolderOut, summary="Give a folder a display name")
def write_alias(body: ObsAliasBody, db: Session = Depends(get_obs_db)):
    """Only the name Observatory shows; the folder on disk is never renamed. Blank clears it."""
    return cat.set_alias(db, scope_id(db, body.root), body.folder, body.name)


@router.put("/covers", response_model=ObsFolderOut, summary="Choose a folder's cover")
def write_cover(body: ObsCoverBody, db: Session = Depends(get_obs_db)):
    """Pick a photo or video from the folder or beneath it; a null path goes back to automatic."""
    return cat.set_cover(db, scope_id(db, body.root), body.folder, body.path)
