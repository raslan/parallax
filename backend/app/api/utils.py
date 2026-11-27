from fastapi import HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.models.job import Job, JobStatus
from app.services.image_formats import render_jpeg


def heif_jpeg_response(path: str, headers: dict[str, str]) -> Response:
    """A JPEG copy of a HEIC/HEIF photo, which browsers cannot show themselves. Blocking.
    422 when the file cannot be decoded."""
    try:
        content = render_jpeg(path)
    except ValueError:
        raise HTTPException(422, "Could not decode this image") from None
    return Response(content, media_type="image/jpeg", headers=headers)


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
