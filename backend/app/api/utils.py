from fastapi import HTTPException
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.models.job import Job, JobStatus
from app.services import playback_copy
from app.services.image_formats import render_jpeg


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
