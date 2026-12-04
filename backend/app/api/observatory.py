"""Observatory: the catalogue of the chosen folder, plus your favorites, names and covers.

Reads answer from Observatory's own database (`DATA_DIR/observatory.db`); the files themselves
are never changed. Plain `def` routes run in the threadpool; the two that queue a scan are
`async` because the job queue is, and do their blocking work in `run_in_threadpool`.
"""

import contextlib
import json
import logging
import os
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse, Response
from sqlalchemy.orm import Session

from app.api.utils import heif_jpeg_response, player_file_response
from app.database import get_db
from app.models.job import Job, JobStatus, JobType
from app.observatory_db import ObservatoryUnavailable, get_obs_db
from app.schemas import (
    ObsAliasBody,
    ObsAllEntryOut,
    ObsCacheCleared,
    ObsCoverBody,
    ObsEntryOut,
    ObsFavoriteBody,
    ObsFavoriteOut,
    ObsFolderOut,
    ObsFolderView,
    ObsLiveClipsBody,
    ObsLiveClipsOut,
    ObsRemovedRoot,
    ObsRootAddBody,
    ObsRootAdded,
    ObsRootBody,
    ObsRootChanged,
    ObsRootItem,
    ObsRootOut,
    ObsRootPatchBody,
    ObsRootsRemoved,
    ObsScanStarted,
    ObsSearchResult,
    ObsStreamBody,
    ObsSubtitleTrack,
)
from app.services import observatory_catalogue as cat
from app.services import observatory_files as files
from app.services import observatory_live as live
from app.services import observatory_subtitles as subs
from app.services import observatory_user_data as ud
from app.services import stream_cache
from app.services.image_formats import is_heif
from app.services.observatory_cache import clear_all, remove_library_cache
from app.services.observatory_peaks_job import peaks_state, queue_peaks
from app.services.observatory_roots import (
    LibraryRemoving,
    add_root,
    delete_removed_data,
    find_root,
    flag_removed,
    list_roots,
    purge_removed,
    removed_roots,
    restore_root,
    scope_id,
)
from app.services.observatory_scan_job import (
    ScanAlreadyActive,
    active_root_ids,
    create_scan_job,
    queue_scan,
    scan_active,
)
from app.services.observatory_user_data import normalize_rel
from app.services.sandbox_common import validate_root

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/observatory", tags=["observatory"])

Kind = Literal["video", "image", "audio"]
# Every route but `/root` works on one folder: the first by position unless `root` names another.
RootId = Annotated[
    int | None,
    Query(description="Which folder to use (its id); the first one when left out."),
]


def _root_item(
    root, active: bool, file_count: int = 0, favorites: int = 0, names: int = 0
) -> ObsRootItem:
    return ObsRootItem(
        id=root.id,
        path=root.path,
        name=root.name,
        position=root.position,
        last_scan_at=root.last_scan_at,
        last_scan_status=root.last_scan_status,
        scan_active=active,
        audio_start=root.audio_start,
        file_count=file_count,
        favorites=favorites,
        names=names,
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


@router.get(
    "/roots",
    response_model=list[ObsRootItem] | list[ObsRemovedRoot],
    summary="Every Observatory folder",
)
def read_roots(
    removed: bool = Query(
        default=False,
        description="List the removed libraries (with the favorites and names kept for each) "
        "instead of the live ones.",
    ),
    db: Session = Depends(get_obs_db),
    main: Session = Depends(get_db),
):
    if removed:
        return [ObsRemovedRoot(**vars(r)) for r in removed_roots(db)]
    active = active_root_ids(main)
    counts = cat.file_counts(db)
    favorites, names = cat.kept_counts(db)
    return [
        _root_item(
            r, r.id in active, counts.get(r.id, 0), favorites.get(r.id, 0), names.get(r.id, 0)
        )
        for r in list_roots(db)
    ]


@router.patch("/roots/{root_id}", response_model=ObsRootItem, summary="Change a library's settings")
def patch_root(
    root_id: int,
    body: ObsRootPatchBody,
    db: Session = Depends(get_obs_db),
    main: Session = Depends(get_db),
):
    """Sets (or clears, with null or an empty string) the folder the Audio page opens in."""
    root = find_root(db, root_id)
    folder = normalize_rel(body.audio_start) if body.audio_start else ""
    if folder and not cat.folder_known(db, root.id, folder):
        raise HTTPException(400, "That folder is not in this library")
    root.audio_start = folder or None
    db.commit()
    count = cat.file_counts(db).get(root.id, 0)
    favorites, names = cat.kept_counts(db)
    return _root_item(
        root,
        root.id in active_root_ids(main),
        count,
        favorites.get(root.id, 0),
        names.get(root.id, 0),
    )


@router.post("/cache/clear", response_model=ObsCacheCleared, summary="Clear the cached previews")
def clear_cache():
    """Deletes every library's thumbnails and MP3 copies (best effort); they are made again on
    demand."""
    return ObsCacheCleared(removed=clear_all())


def _cancel_library_jobs(main: Session, root_id: int) -> None:
    """Cancel the library's pending or running scan and waveform jobs, the way the Jobs page's
    cancel does."""
    from app.api.jobs import cancel_job

    live = [JobStatus.PENDING, JobStatus.RUNNING]
    types = [JobType.OBSERVATORY_SCAN, JobType.OBSERVATORY_PEAKS]
    for job_id, settings in main.query(Job.id, Job.settings).filter(
        Job.type.in_(types), Job.status.in_(live)
    ):
        try:
            if json.loads(settings or "{}").get("root_id") != root_id:
                continue
        except ValueError:
            continue
        with contextlib.suppress(HTTPException):  # it ended in the meantime
            cancel_job(job_id, main)


def _remove_library(db: Session, main: Session, root_id: int, keep: bool) -> None:
    """Flag it removed first (committed: every route 404s from then on), then cancel its jobs,
    delete its index and last its cache files. A job still winding down cleans up after itself
    when it ends. The media files themselves are never touched."""
    flag_removed(db, root_id)  # 404 for an unknown or already removed one
    _cancel_library_jobs(main, root_id)
    purge_removed(db, root_id, keep)
    remove_library_cache(root_id)


def _scan_or_unrevive(db: Session, main: Session, root_id: int) -> int:
    """Queue the scan of a just-added or revived library. A revived one whose old scan is still
    winding down is hidden again and refused, rather than left revived with an error."""
    try:
        return create_scan_job(main, root_id)
    except ScanAlreadyActive:
        flag_removed(db, root_id)
        raise LibraryRemoving(
            "That library is still being removed. Try again in a moment."
        ) from None


Keep = Annotated[
    bool,
    Query(description="Keep the favorites and folder names (they come back if it is added again)."),
]


@router.delete("/roots", response_model=ObsRootsRemoved, summary="Remove every Observatory library")
def remove_all_roots(
    keep: Keep, db: Session = Depends(get_obs_db), main: Session = Depends(get_db)
):
    """Removes each library exactly as removing it one by one does (best effort: one that fails
    does not stop the rest). Media files are never touched."""
    removed = 0
    for root in list_roots(db):
        try:
            _remove_library(db, main, root.id, keep)
            removed += 1
        except Exception:
            logger.exception("could not remove Observatory library %s", root.id)
            db.rollback()
    return ObsRootsRemoved(removed=removed)


@router.delete("/roots/{root_id}", status_code=204, summary="Remove an Observatory library")
def remove_root_route(
    root_id: int, keep: Keep, db: Session = Depends(get_obs_db), main: Session = Depends(get_db)
):
    """Removes the library from Observatory and deletes its thumbnails and MP3 copies; the
    media files are never touched."""
    _remove_library(db, main, root_id, keep)
    return Response(status_code=204)


@router.post(
    "/roots/{root_id}/restore", response_model=ObsRootAdded, summary="Bring a library back"
)
async def restore_root_route(
    root_id: int, db: Session = Depends(get_obs_db), main: Session = Depends(get_db)
):
    """Revives a removed library (its kept favorites and names return) and scans it."""

    def prepare() -> tuple[ObsRootAdded, str]:
        root = restore_root(db, root_id)
        job_id = _scan_or_unrevive(db, main, root.id)
        favorites, names = cat.kept_counts(db)  # the kept ones came back with it
        item = _root_item(root, True, 0, favorites.get(root.id, 0), names.get(root.id, 0))
        return ObsRootAdded(**item.model_dump(), job_id=job_id), root.path

    result, path = await run_in_threadpool(prepare)
    await queue_scan(result.job_id, result.id, path)
    return result


@router.delete(
    "/roots/{root_id}/data", status_code=204, summary="Forget a removed library's kept data"
)
def delete_removed_root_data(root_id: int, db: Session = Depends(get_obs_db)):
    """Deletes the favorites and folder names kept for a removed library. A live library is
    refused (409 `not_removed`)."""
    delete_removed_data(db, root_id)
    return Response(status_code=204)


@router.post("/roots", response_model=ObsRootAdded, summary="Add an Observatory folder")
async def add_root_route(
    body: ObsRootAddBody, db: Session = Depends(get_obs_db), main: Session = Depends(get_db)
):
    """Add another folder and scan it. A folder that is, holds or sits inside one already added
    is refused, since its files would be listed twice."""

    def prepare() -> tuple[ObsRootAdded, str]:
        root = add_root(db, validate_root(body.path), body.name)
        job_id = _scan_or_unrevive(db, main, root.id)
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


async def _queue_root_scan(root: int | None, db: Session, main: Session, refresh: bool):
    def prepare() -> tuple[int, int, str]:
        found = find_root(db, root)
        if found is None:
            raise cat.NoRoot("No folder chosen yet")
        return create_scan_job(main, found.id, refresh), found.id, found.path

    job_id, root_id, path = await run_in_threadpool(prepare)
    await queue_scan(job_id, root_id, path, refresh)
    return ObsScanStarted(job_id=job_id)


@router.post("/scan", response_model=ObsScanStarted, summary="Rescan a folder")
async def start_scan(
    root: RootId = None, db: Session = Depends(get_obs_db), main: Session = Depends(get_db)
):
    return await _queue_root_scan(root, db, main, refresh=False)


@router.post("/refresh", response_model=ObsScanStarted, summary="Refresh a folder's file data")
async def start_refresh(
    root: RootId = None, db: Session = Depends(get_obs_db), main: Session = Depends(get_db)
):
    """Re-reads dates and other details for every file in the folder, changed or not, and
    updates them in place. Favorites, names and covers are kept. Refused (409) while a scan or
    another refresh of the same folder is pending or running."""
    return await _queue_root_scan(root, db, main, refresh=True)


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
    AIFF and the like) is sent as an MP3 copy, made on the first request. Ogg Opus, and an MP3
    or raw AAC file that states no length, are sent as a copy of the same audio, not
    re-encoded, so that the length is right and seeking works."""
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
    return player_file_response(
        real,
        {"Cache-Control": "no-store", "Content-Disposition": "inline", **_NO_SNIFF},
        media_type or files.MIME_TYPES.get(ext, "application/octet-stream"),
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
    return stream_cache.start_prepare(files.streamable(db, body.root, body.path), body.plays_hev1)


@router.get("/stream/prepare-status", summary="Check on a video being prepared")
def stream_prepare_status(
    path: str = Query(description="The video's path, relative to its folder."),
    root: RootId = None,
    plays_hev1: bool = Query(
        True,
        alias="playsHev1",
        description="Whether the asking browser can play HEVC tagged hev1 in an MP4.",
    ),
    db: Session = Depends(get_obs_db),
):
    return stream_cache.needs_prepare(files.streamable(db, root, path), plays_hev1)


@router.post("/live-clips", response_model=ObsLiveClipsOut, summary="Find the clips of Live Photos")
def live_clips(body: ObsLiveClipsBody, db: Session = Depends(get_obs_db)):
    """For each listed photo, the video clip that belongs to it (an iPhone Live Photo), or null.
    A clip is paired only when it is provable, and the files are only read. Clips are left out of
    the folder views and search, since the photo plays them."""
    keys = {path: ud.normalize_rel(path) for path in body.paths}
    found = live.pair_requested(db, body.root, sorted({k for k in keys.values() if k}))
    return ObsLiveClipsOut(clips={path: found.get(rel) for path, rel in keys.items()})


@router.get(
    "/subtitle-tracks",
    response_model=list[ObsSubtitleTrack],
    summary="The subtitles beside a video",
)
def subtitle_tracks(
    path: str = Query(description="The video's path, relative to its folder."),
    root: RootId = None,
    db: Session = Depends(get_obs_db),
):
    """The subtitle files that belong to a listed video, found on disk with the same rules
    Parallax uses: the file name starts with the video's name, an optional language and
    labels follow, in the video's folder or any folder below it. Files are only read."""
    served = files.resolve(db, root, path)
    if served.kind != "video":
        raise HTTPException(415, "Not a video file")
    return [
        ObsSubtitleTrack(
            lang=t.lang,
            label=t.label,
            hearing_impaired=t.hearing_impaired,
            machine_made=t.machine_made,
            url=subs.track_url(served, t),
        )
        for t in subs.tracks_of(served)
    ]


@router.get("/subtitle", summary="One subtitle of a video, as WebVTT")
def read_subtitle(
    path: str = Query(description="The video's path, relative to its folder."),
    sub: str = Query(description="The subtitle's path relative to the video's folder."),
    root: RootId = None,
    db: Session = Depends(get_obs_db),
):
    """Only a subtitle that `GET /subtitle-tracks` lists for that video is served."""
    served = files.resolve(db, root, path)
    if served.kind != "video":
        raise HTTPException(415, "Not a video file")
    vtt = subs.vtt_of(served, sub)
    if vtt is None:
        raise HTTPException(404, "That subtitle is not there")
    return Response(vtt, media_type="text/vtt; charset=utf-8", headers={**_NO_SNIFF})


@router.get("/folder", response_model=ObsFolderView, summary="One folder: subfolders and files")
def read_folder(
    path: str = "",
    kind: Kind | None = None,
    sort: Literal[
        "name", "extension", "size", "duration", "bitrate", "date", "added", "modified"
    ] = "name",
    dir: Literal["asc", "desc"] | None = None,
    root: RootId = None,
    db: Session = Depends(get_obs_db),
):
    """`dir` defaults to the key's natural direction: name and extension A to Z, everything else
    largest, newest or longest first. A file with no value for the key stays last either way.
    Folders always stay A to Z, whatever the key and direction."""
    return cat.folder_view(
        db,
        scope_id(db, root),
        ud.normalize_rel(path),
        kind,
        sort,
        None if dir is None else dir == "desc",
    )


@router.get(
    "/all",
    response_model=list[ObsAllEntryOut],
    summary="Every photo and video in the library",
)
def read_all(
    kind: Literal["video", "image"] | None = None,
    sort: Literal[
        "name", "extension", "size", "duration", "bitrate", "date", "added", "modified"
    ] = "name",
    dir: Literal["asc", "desc"] | None = None,
    root: RootId = None,
    db: Session = Depends(get_obs_db),
):
    """Every video and image in one library, sorted like `/folder`; audio has its own page."""
    return cat.all_files(db, scope_id(db, root), kind, sort, None if dir is None else dir == "desc")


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
