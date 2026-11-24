import json
import os

from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.database import SessionLocal, get_db
from app.models.image import ImageFile, ImageStatus
from app.models.job import Job, JobStatus, JobType
from app.queue import enqueue
from app.schemas import (
    ImageCompressEstimateRequest,
    ImageCompressEstimateResponse,
    ImageCompressSkipped,
    ImageCompressStartRequest,
    ImageCompressStartResponse,
)
from app.services import image_compress_estimate as estimator
from app.services import image_compress_plan as plan
from app.services import live_photo
from app.services.image_compressor import run_image_compress_job

router = APIRouter(prefix="/image-compress", tags=["image-compress"])


def _estimate_existing(
    candidates: list[tuple[int, str, int]],
    fmt: str,
    quality: int,
    max_resolution: int | None,
    strip_metadata: bool,
) -> dict:
    """Runs in the threadpool: the `isfile` stats and the encoding both block."""
    rows = [(i, p, s) for i, p, s in candidates if os.path.isfile(p)]
    return estimator.estimate(
        rows, fmt, quality, max_resolution, strip_metadata, time_budget=estimator.TIME_BUDGET_S
    )


@router.post(
    "/estimate",
    response_model=ImageCompressEstimateResponse,
    summary="Estimate image compression savings",
    description=(
        "Encodes a small sample of the selected images in memory with the chosen settings and "
        "returns the sizes per input format group. Nothing is written to disk."
    ),
)
async def estimate_savings(req: ImageCompressEstimateRequest):
    if not req.file_ids:
        raise HTTPException(422, "No files specified")
    ids = list(dict.fromkeys(req.file_ids))
    # Short session for the rows only: it is closed before any (slow) encoding.
    db = SessionLocal()
    try:
        found = db.query(ImageFile).filter(ImageFile.id.in_(ids)).all()
        if len(found) != len(ids):
            raise HTTPException(422, "One or more file IDs not found")
        candidates = [(r.id, r.path, r.size) for r in found if r.status != ImageStatus.QUARANTINED]
    finally:
        db.close()
    return await run_in_threadpool(
        _estimate_existing,
        candidates,
        req.format,
        req.quality,
        req.max_resolution,
        req.strip_metadata,
    )


@router.post(
    "/start",
    response_model=ImageCompressStartResponse,
    summary="Start an image compress job",
    description=(
        "Queues a job that re-encodes the selected images with the chosen settings. Images that "
        "cannot be compressed (quarantined, unsupported format) are returned in `skipped`."
    ),
)
async def start_image_compress(req: ImageCompressStartRequest, db: Session = Depends(get_db)):
    if not req.file_ids:
        raise HTTPException(422, "No files specified")
    ids = list(dict.fromkeys(req.file_ids))
    rows = db.query(ImageFile).filter(ImageFile.id.in_(ids)).all()
    if len(rows) != len(ids):
        raise HTTPException(422, "One or more file IDs not found")
    library_ids = {r.library_id for r in rows}
    if len(library_ids) != 1:
        raise HTTPException(422, "All files must be in the same library")
    library_id = library_ids.pop()

    by_id = {r.id: (r.path, r.status) for r in rows}
    # Release the pooled connection before touching the filesystem.
    db.close()

    runnable: list[int] = []
    skipped: list[ImageCompressSkipped] = []
    for fid in ids:
        path, status = by_id[fid]
        if status == ImageStatus.QUARANTINED:
            skipped.append(ImageCompressSkipped(id=fid, reason="image is quarantined"))
            continue
        reason = plan.skip_reason(path)
        if reason:
            skipped.append(ImageCompressSkipped(id=fid, reason=reason))
        else:
            runnable.append(fid)
    if not runnable:
        raise HTTPException(422, "None of the selected images can be compressed")

    if req.live_photos == "keep_clip":
        # The server finds Live Photos itself; it never trusts client-supplied clip info.
        paths = [by_id[fid][0] for fid in runnable]
        clips = await run_in_threadpool(live_photo.find_clips, paths)
        if any(not plan.live_keep_clip_allowed(p, req.format, req.strip_metadata) for p in clips):
            raise HTTPException(
                422,
                "Keeping the clip needs a JPEG result with metadata kept. "
                "Choose another Live Photo option or change the format.",
            )

    # `db` was closed above on purpose (no pooled connection held across the filesystem and
    # exiftool work); the session is reused here and SQLAlchemy reopens it on first use.
    job = Job(
        type=JobType.IMAGE_COMPRESS,
        status=JobStatus.PENDING,
        library_id=library_id,
        total_files=len(runnable),
        settings=json.dumps(
            {
                "file_ids": ids,
                "format": req.format,
                "quality": req.quality,
                "max_resolution": req.max_resolution,
                "strip_metadata": req.strip_metadata,
                "keep_original": req.keep_original,
                "live_photos": req.live_photos,
                "skipped": [s.model_dump() for s in skipped],
            }
        ),
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    job_id = job.id

    await enqueue(
        job_id,
        run_image_compress_job,
        job_id,
        runnable,
        req.format,
        req.quality,
        req.max_resolution,
        req.strip_metadata,
        req.keep_original,
        req.live_photos,
    )
    return ImageCompressStartResponse(job_id=job_id, skipped=skipped)
