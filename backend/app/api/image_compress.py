import os

from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool

from app.database import SessionLocal
from app.models.image import ImageFile, ImageStatus
from app.schemas import ImageCompressEstimateRequest, ImageCompressEstimateResponse
from app.services import image_compress_estimate as estimator

router = APIRouter(prefix="/image-compress", tags=["image-compress"])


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
    rows = [(i, p, s) for i, p, s in candidates if os.path.isfile(p)]
    result = await run_in_threadpool(
        estimator.estimate,
        rows,
        req.format,
        req.quality,
        req.max_resolution,
        req.strip_metadata,
        time_budget=estimator.TIME_BUDGET_S,
    )
    return result
