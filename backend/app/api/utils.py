import contextlib
import os

from fastapi import HTTPException
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.models.job import Job, JobStatus
from app.models.settings import get_setting
from app.services import organize_files, playback_copy
from app.services.image_formats import is_heif, render_jpeg
from app.services.organize_scan import TreeScan
from app.services.sandbox_common import PathNotFound, kind_of, resolve_inside

MAX_DETAILS = 50


def heif_jpeg_response(path: str, headers: dict[str, str]) -> Response:
    """A JPEG copy of a HEIC/HEIF photo, which browsers cannot show themselves. Blocking.
    422 when the file cannot be decoded."""
    try:
        content = render_jpeg(path)
    except ValueError:
        raise HTTPException(422, "Could not decode this image") from None
    return Response(content, media_type="image/jpeg", headers=headers)


def player_file_response(
    path: str, headers: dict[str, str], media_type: str | None = None
) -> FileResponse:
    """A file a player reads, with Range support. One whose own container would give the browser
    a wrong length goes out as a temporary copy (`services/playback_copy.py`). Blocking."""
    copy = playback_copy.playback_copy(path)
    if copy is None:
        return FileResponse(path, media_type=media_type, headers=headers)
    # `stat_result`, not headers of our own: it is also what an If-Range is compared with.
    return FileResponse(
        copy.path, media_type=copy.media_type, headers=headers, stat_result=copy.stat
    )


def saved_root(db: Session, key: str) -> str:
    """The folder saved under the setting ``key``, or 409 when unset, no longer a directory,
    or no longer itself (the saved realpath became a symlink, or a parent was swapped).

    Closes ``db`` right after reading the setting, before any filesystem check, so
    no pooled connection is held across slow I/O (a stale mount can hang isdir).
    Every caller is done with the session once it has the root."""
    root = get_setting(db, key, "")
    db.close()
    if not root:
        raise HTTPException(409, "No folder selected")
    if not os.path.isdir(root) or os.path.realpath(root) != root:
        raise HTTPException(409, "Folder is no longer available")
    return root


# The folder-browsing helpers below take an already saved root; sandbox refusals raise
# SandboxError, mapped app-wide.


def cached_folder(scan: TreeScan, root: str, real: str) -> dict:
    state = scan.state()
    running = state["status"] == "running"
    view = None if running and not state["refreshing"] else scan.folder_view(root, real)
    if view is None:
        # ``real`` is on disk, so during a scan it is only missing from the older tree.
        raise HTTPException(409, "scanning") if running else HTTPException(404, "Folder not found")
    return view


def folder_files(real: str) -> list[dict]:
    if not os.path.isdir(real):
        raise HTTPException(400, "Not a folder")
    try:
        return organize_files.list_files(real)
    except OSError as e:
        raise HTTPException(409, "Folder could not be read") from e


def check_batch(paths: list[str]) -> None:
    if len(paths) > MAX_DETAILS:
        raise HTTPException(400, f"At most {MAX_DETAILS} paths per request")


def batch_paths(root: str, paths: list[str]) -> list[str]:
    """``paths`` deduplicated, each sandboxed. A file that vanished stays in the list."""
    unique = list(dict.fromkeys(paths))
    for p in unique:
        with contextlib.suppress(PathNotFound):  # the service lstat()s the raw path
            resolve_inside(root, p)
    return unique


def sandboxed_file(root: str, path: str) -> str:
    """The real path of a servable file inside ``root``."""
    real = resolve_inside(root, path)
    if not organize_files.servable_file(path):
        raise HTTPException(404, "File not found")
    return real


def video_only(real: str) -> str:
    if kind_of(real) != "video":
        raise HTTPException(415, "Not a video file")
    return real


def thumbnail_response(real: str) -> Response:
    thumb = organize_files.thumbnail_for(real)
    if thumb is None or not os.path.exists(real):
        raise HTTPException(404, "No thumbnail")
    # Read it now rather than FileResponse(thumb): eviction may delete the cache
    # entry before the response is sent, which would be a 500 instead of a 404.
    try:
        with open(thumb, "rb") as fh:
            data = fh.read()
    except OSError as e:
        raise HTTPException(404, "No thumbnail") from e
    return Response(data, media_type="image/jpeg", headers={"Cache-Control": "max-age=3600"})


def media_response(real: str) -> Response:
    if kind_of(real) == "other":  # media only: never serve e.g. HTML same-origin
        raise HTTPException(415, "Not a media file")
    headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
    if is_heif(real):  # browsers cannot show HEIC/HEIF: send a JPEG copy, as the image viewer does
        return heif_jpeg_response(real, headers)
    return player_file_response(real, headers)  # Range (206) for video/audio seeking


def active_job_exists(db: Session, library_id: int, job_type: str) -> bool:
    return (
        db.query(Job)
        .filter(
            Job.library_id == library_id,
            Job.type == job_type,
            Job.status.in_([JobStatus.RUNNING, JobStatus.PENDING]),
        )
        .first()
        is not None
    )
