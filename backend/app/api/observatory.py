"""Observatory: your favorites, folder names and covers, and the serving of the files it shows.

Its libraries are the folders added in Settings; the screens read the same catalogue the Files
pages do. The files themselves are never changed. Plain `def` routes run in the threadpool.
"""

import os
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse, Response
from sqlalchemy.orm import Session

from app.api.utils import heif_jpeg_response, player_file_response
from app.database import get_db
from app.observatory_db import ObservatoryUnavailable, get_obs_db
from app.schemas import (
    ObsAliasBody,
    ObsAliasItem,
    ObsCacheCleared,
    ObsColorOut,
    ObsCoverBody,
    ObsCoverItem,
    ObsFavoriteBody,
    ObsFavoriteItem,
    ObsFavoriteMatchBody,
    ObsFavoriteMatchOut,
    ObsFavoriteOut,
    ObsStreamBody,
    ObsSubtitleTrack,
    ObsUserData,
)
from app.services import observatory_data as data
from app.services import observatory_files as files
from app.services import observatory_subtitles as subs
from app.services import stream_cache
from app.services.image_formats import is_heif
from app.services.observatory_cache import clear_all
from app.services.observatory_color import auto_color, entry_color
from app.services.observatory_keys import InvalidRelPath, normalize_rel
from app.services.observatory_library import (
    CatalogueError,
    InvalidCover,
    find_file,
    find_library,
)
from app.services.observatory_peaks_job import peaks_state, queue_peaks

router = APIRouter(prefix="/observatory", tags=["observatory"])

Library = Annotated[int, Query(description="The library: a folder added in Settings (its id).")]
_NO_SNIFF = {"X-Content-Type-Options": "nosniff"}
_NO_CACHE = {"Cache-Control": "no-store"}


def observatory_error_handler(
    request: Request | None, exc: CatalogueError | InvalidRelPath | ObservatoryUnavailable
) -> JSONResponse:
    """The one place Observatory's typed errors become a status + `{"detail": message}`."""
    if isinstance(exc, CatalogueError):
        status = exc.status
    elif isinstance(exc, ObservatoryUnavailable):
        status = 503
    else:
        status = 400
    body = {"detail": str(exc)}
    if getattr(exc, "code", None):
        body["code"] = exc.code
    return JSONResponse(body, status_code=status)


OBSERVATORY_ERRORS = (CatalogueError, InvalidRelPath, ObservatoryUnavailable)


@router.post("/cache/clear", response_model=ObsCacheCleared, summary="Clear the cached previews")
def clear_cache():
    """Deletes every library's cached previews and converted audio; they are made again when
    asked for. Nothing you chose is touched."""
    return ObsCacheCleared(removed=clear_all())


@router.get("/file", summary="A file's bytes", response_class=FileResponse)
def read_file(
    library: Library,
    path: str = Query(description="The file's path, relative to its folder."),
    db: Session = Depends(get_db),
):
    """Serves a photo, video or audio file of a library, with Range support so a player can seek.
    Only catalogued media is served. HEIC and HEIF photos are sent as a JPEG copy, which browsers
    can show. Audio a browser cannot play (WMA, AIFF and the like) is sent as an MP3 copy, made on
    the first request. Ogg Opus, and an MP3 or raw AAC file that states no length, are sent as a
    copy of the same audio, not re-encoded, so that the length is right and seeking works."""
    served = files.resolve(db, library, path)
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
    library: Library,
    path: str = Query(description="The file's path, relative to its folder."),
    size: int = Query(default=files.DEFAULT_SIZE, description="Longest edge: 240, 480 or 960."),
    db: Session = Depends(get_db),
):
    """A WebP preview (a video's frame about a tenth in). A file that cannot be decoded gets a
    plain grey placeholder (not cached by the browser) and is not tried again for a day."""
    files.check_size(size)
    served = files.resolve(db, library, path)  # the session is closed: none held while decoding
    made = files.thumbnail(served, size)
    if made is None:
        return Response(
            files.placeholder(), media_type="image/png", headers={"Cache-Control": "no-store"}
        )
    image, etag = made
    headers = {"ETag": etag, "Cache-Control": "private, max-age=86400"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    return Response(image, media_type="image/webp", headers=headers)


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
    library: Library,
    path: str = Query(description="The audio file's path, relative to its folder."),
    obs: Session = Depends(get_obs_db),
    main: Session = Depends(get_db),
):
    """The waveform of a catalogued audio file. The first request starts a background job and
    answers 202; once it is done the same request returns the stored peaks. A changed file is
    drawn again."""
    state = await run_in_threadpool(peaks_state, obs, main, library, path)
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
        state.data, media_type="application/octet-stream", headers={**_NO_CACHE, **_NO_SNIFF}
    )


@router.post("/stream/prepare", summary="Get a video ready to play")
def stream_prepare(body: ObsStreamBody, db: Session = Depends(get_db)):
    """Starts (or reports) the preparation a video may need before it plays smoothly. Same
    response as the player's own prepare call."""
    return stream_cache.start_prepare(
        files.streamable(db, body.library, body.path), body.plays_hev1
    )


@router.get("/stream/prepare-status", summary="Check on a video being prepared")
def stream_prepare_status(
    library: Library,
    path: str = Query(description="The video's path, relative to its folder."),
    plays_hev1: bool = Query(
        True,
        alias="playsHev1",
        description="Whether the asking browser can play HEVC tagged hev1 in an MP4.",
    ),
    db: Session = Depends(get_db),
):
    return stream_cache.needs_prepare(files.streamable(db, library, path), plays_hev1)


@router.get(
    "/subtitle-tracks",
    response_model=list[ObsSubtitleTrack],
    summary="The subtitles beside a video",
)
def subtitle_tracks(
    library: Library,
    path: str = Query(description="The video's path, relative to its folder."),
    db: Session = Depends(get_db),
):
    """The subtitle files that belong to a catalogued video, found on disk with the same rules
    Parallax uses: the file name starts with the video's name, an optional language and
    labels follow, in the video's folder or any folder below it. Files are only read."""
    served = files.resolve(db, library, path)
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
    library: Library,
    path: str = Query(description="The video's path, relative to its folder."),
    sub: str = Query(description="The subtitle's path relative to the video's folder."),
    db: Session = Depends(get_db),
):
    """Only a subtitle that `GET /subtitle-tracks` lists for that video is served."""
    served = files.resolve(db, library, path)
    if served.kind != "video":
        raise HTTPException(415, "Not a video file")
    vtt = subs.vtt_of(served, sub)
    if vtt is None:
        raise HTTPException(404, "That subtitle is not there")
    return Response(vtt, media_type="text/vtt; charset=utf-8", headers={**_NO_SNIFF})


@router.get("/data", response_model=ObsUserData, summary="Your favorites, names and covers")
def read_data(library: Library, main: Session = Depends(get_db), db: Session = Depends(get_obs_db)):
    """Everything you chose in one library, in one answer; the screens join it to the files."""
    folder = find_library(main, library)
    return ObsUserData(
        favorites=[
            ObsFavoriteItem(path=p, created_at=at) for p, at in data.favorites(db, folder.id)
        ],
        aliases=[ObsAliasItem(folder=f, name=n) for f, n in data.aliases(db, folder.id).items()],
        covers=[
            ObsCoverItem(folder=f, path=p, color=c)
            for f, (p, c) in data.covers(db, folder.id).items()
        ],
    )


@router.put("/favorites", response_model=ObsFavoriteOut, summary="Star or unstar a file")
def write_favorite(
    body: ObsFavoriteBody, main: Session = Depends(get_db), db: Session = Depends(get_obs_db)
):
    folder = find_library(main, body.library)
    rel = normalize_rel(body.path)
    folder_id, path = folder.id, None
    if body.on:
        if (found := find_file(main, folder.path, rel)) is None:
            raise HTTPException(404, "That file is not in Observatory")
        path = found[1]
    main.close()  # no main-database session held while the file is read
    data.set_favorite(db, folder_id, rel, body.on, path)
    return ObsFavoriteOut(path=rel, favorite=body.on)


@router.post(
    "/favorites/match",
    response_model=ObsFavoriteMatchOut,
    summary="Which of these files are starred",
)
def match_favorites(
    body: ObsFavoriteMatchBody,
    main: Session = Depends(get_db),
    db: Session = Depends(get_obs_db),
):
    """Takes full file paths and returns those that are starred. A path outside every library is
    left out."""
    return ObsFavoriteMatchOut(favorites=data.starred(main, db, body.paths))


@router.put("/aliases", response_model=ObsAliasItem, summary="Give a folder a display name")
def write_alias(
    body: ObsAliasBody, main: Session = Depends(get_db), db: Session = Depends(get_obs_db)
):
    """Only the name Observatory shows; the folder on disk is never renamed. Blank clears it."""
    folder = find_library(main, body.library)
    data.set_alias(db, folder.id, body.folder, body.name)
    name = body.name.strip() if body.name else ""
    return ObsAliasItem(folder=normalize_rel(body.folder), name=name)


@router.put("/covers", response_model=ObsCoverItem, summary="Choose a folder's cover")
def write_cover(
    body: ObsCoverBody, main: Session = Depends(get_db), db: Session = Depends(get_obs_db)
):
    """Pick a photo or video from the folder or beneath it; a null path goes back to automatic."""
    folder = find_library(main, body.library)
    where = normalize_rel(body.folder)
    if body.path is None:
        data.set_cover(db, folder.id, where, None, None)
        return ObsCoverItem(folder=where, path=None, color=None)
    rel = normalize_rel(body.path)
    found = find_file(main, folder.path, rel)
    if found is None:
        raise HTTPException(404, "That file is not in Observatory")
    if found[0] not in ("image", "video") or (where and not rel.startswith(f"{where}/")):
        raise InvalidCover("A cover must be a photo or video in the folder or beneath it")
    color = entry_color(main, folder.id, rel)
    data.set_cover(db, folder.id, where, rel, color)
    return ObsCoverItem(folder=where, path=rel, color=color)


@router.get("/cover-color", response_model=ObsColorOut, summary="The colour of a folder's cover")
def read_cover_color(
    library: Library,
    folder: str = Query(description="The folder, a path from the library's top."),
    path: str = Query(description="Its automatic cover, a file in or below it."),
    main: Session = Depends(get_db),
    db: Session = Depends(get_obs_db),
):
    """The dominant colour of the picture, kept until the picture changes."""
    color = auto_color(main, db, library, normalize_rel(folder), normalize_rel(path))
    return ObsColorOut(color=color)
