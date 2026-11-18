import asyncio
import os
import shutil

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel
from sqlalchemy import asc, desc, func, nullslast
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.database import DATA_DIR, SessionLocal, get_db
from app.models.image import ImageDetection, ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.schemas import ImageDetectionRead, ImageRead, ImagesResponse
from app.services import stats
from app.services.image_formats import AVIF_EXTENSION, is_heif, render_jpeg
from app.services.image_quarantine import forget_image_row, move_to_quarantine
from app.services.image_scanner import get_or_create_image_thumbnail


class BulkQuarantineRequest(BaseModel):
    ids: list[int]


router = APIRouter(prefix="/images", tags=["images"])

THUMBNAIL_DIR = os.path.join(DATA_DIR, "image-thumbnails")

_SORT_COLUMNS = {
    "filename": ImageFile.filename,
    "size": ImageFile.size,
    "date": ImageFile.exif_date,
    "width": ImageFile.width,
    "height": ImageFile.height,
}


@router.get("/stream")
async def stream_images(library_id: int | None = Query(None)):
    """SSE stream — same shape as GET /files/stream, over ImageFile instead."""

    async def generate():
        last_payload = None
        idle_ticks = 0
        while True:

            def _compute_signature():
                db = SessionLocal()
                try:
                    q = db.query(
                        func.count(ImageFile.id),
                        func.max(ImageFile.id),
                        func.max(ImageFile.updated_at),
                    )
                    if library_id is not None:
                        q = q.filter(ImageFile.library_id == library_id)
                    count, max_id, max_updated = q.one()
                    return f"{count}:{max_id}:{max_updated.isoformat() if max_updated else ''}"
                finally:
                    db.close()

            payload = await run_in_threadpool(_compute_signature)

            if payload != last_payload:
                yield f"data: {payload}\n\n"
                last_payload = payload
                idle_ticks = 0
            else:
                idle_ticks += 1
                if idle_ticks >= 7:
                    yield ": keepalive\n\n"
                    idle_ticks = 0

            await asyncio.sleep(2.0)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


def _detections_for(image_id: int, db: Session) -> list[ImageDetectionRead]:
    rows = db.query(ImageDetection).filter(ImageDetection.image_id == image_id).all()
    return [
        ImageDetectionRead(
            id=r.id,
            image_id=r.image_id,
            label=r.label,
            confidence=r.confidence,
            bbox_json=r.bbox_json,
        )
        for r in rows
    ]


def _to_image_read(f: ImageFile, db: Session) -> ImageRead:
    thumb = os.path.join(THUMBNAIL_DIR, f"{f.id}.jpg")
    return ImageRead(
        id=f.id,
        library_id=f.library_id,
        path=f.path,
        filename=f.filename,
        extension=f.extension,
        size=f.size,
        width=f.width,
        height=f.height,
        exif_date=f.exif_date,
        exif_gps=f.exif_gps,
        exif_camera=f.exif_camera,
        file_mtime=f.file_mtime,
        status=f.status,
        scan_error=f.scan_error,
        scanned_at=f.scanned_at,
        created_at=f.created_at,
        has_thumbnail=os.path.exists(thumb),
        detections=_detections_for(f.id, db),
    )


@router.get("", response_model=ImagesResponse)
def list_images(
    library_id: int | None = Query(None),
    status: str | None = Query(None),
    has_detections: str | None = Query(None),  # "any", "exposed", "none"
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=10000),
    sort_by: str = Query("filename"),
    sort_dir: str = Query("asc"),
    db: Session = Depends(get_db),
):
    q = db.query(ImageFile)
    if library_id is not None:
        q = q.filter(ImageFile.library_id == library_id)
    if status:
        q = q.filter(ImageFile.status == status)
    else:
        q = q.filter(ImageFile.status != ImageStatus.QUARANTINED)
    if has_detections == "any":
        q = q.filter(ImageFile.id.in_(db.query(ImageDetection.image_id).distinct()))
    elif has_detections == "exposed":
        exposed_labels = [
            "FEMALE_BREAST_EXPOSED",
            "MALE_GENITALIA_EXPOSED",
            "FEMALE_GENITALIA_EXPOSED",
            "BUTTOCKS_EXPOSED",
        ]
        q = q.filter(
            ImageFile.id.in_(
                db.query(ImageDetection.image_id)
                .filter(ImageDetection.label.in_(exposed_labels))
                .distinct()
            )
        )
    elif has_detections == "none":
        q = q.filter(~ImageFile.id.in_(db.query(ImageDetection.image_id).distinct()))

    col = _SORT_COLUMNS.get(sort_by, ImageFile.filename)
    order = nullslast(desc(col)) if sort_dir == "desc" else nullslast(asc(col))
    total = q.with_entities(func.count(ImageFile.id)).scalar()
    items = q.order_by(order).offset((page - 1) * page_size).limit(page_size).all()

    return ImagesResponse(
        items=[_to_image_read(f, db) for f in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/quarantined", response_model=ImagesResponse)
def list_quarantined(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100000),
    db: Session = Depends(get_db),
):
    q = db.query(ImageFile).filter(ImageFile.status == ImageStatus.QUARANTINED)
    total = q.with_entities(func.count(ImageFile.id)).scalar()
    items = q.order_by(ImageFile.filename).offset((page - 1) * page_size).limit(page_size).all()
    return ImagesResponse(
        items=[_to_image_read(f, db) for f in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/detections", response_model=ImagesResponse)
def filter_by_detections(
    labels: str = Query(..., description="Comma-separated NudeNet labels"),
    min_confidence: float = Query(0.7, ge=0.0, le=1.0),
    exclude: bool = Query(False, description="Return images that do NOT match the criteria"),
    library_id: int | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100000),
    db: Session = Depends(get_db),
):
    label_list = [label.strip() for label in labels.split(",") if label.strip()]
    if not label_list:
        raise HTTPException(400, "At least one label is required")

    matching_ids = (
        db.query(ImageDetection.image_id)
        .filter(
            ImageDetection.label.in_(label_list),
            ImageDetection.confidence >= min_confidence,
        )
        .distinct()
        .subquery()
    )

    id_filter = ImageFile.id.notin_(matching_ids) if exclude else ImageFile.id.in_(matching_ids)
    q = db.query(ImageFile).filter(id_filter, ImageFile.status != ImageStatus.QUARANTINED)
    if library_id is not None:
        q = q.filter(ImageFile.library_id == library_id)

    total = q.with_entities(func.count(ImageFile.id)).scalar()
    items = q.order_by(ImageFile.filename).offset((page - 1) * page_size).limit(page_size).all()

    return ImagesResponse(
        items=[_to_image_read(f, db) for f in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/duplicates", response_model=list[list[int]])
def get_image_duplicates(
    library_id: int | None = Query(None),
    threshold: int = Query(10, ge=0, le=64),
    db: Session = Depends(get_db),
):
    from app.services.image_duplicates import cluster_by_phash

    q = db.query(ImageFile.id, ImageFile.phash).filter(
        ImageFile.phash.isnot(None),
        ImageFile.status == ImageStatus.SCANNED,
    )
    if library_id is not None:
        q = q.filter(ImageFile.library_id == library_id)
    images = [{"id": row[0], "phash": row[1]} for row in q.all()]
    return cluster_by_phash(images, threshold=threshold)


@router.post("/extract-phash", status_code=202)
async def extract_image_phash_endpoint(
    library_id: int | None = Query(None),
    db: Session = Depends(get_db),
):
    """On-demand pHash extraction for images that lack it — mirrors video's
    POST /libraries/{id}/find-duplicates. The Duplicates page (not
    library-scoped → no library_id) calls this, polls the job, then re-reads
    GET /images/duplicates."""
    if library_id is not None and not db.get(ImageLibrary, library_id):
        raise HTTPException(404, "Library not found")
    already = (
        db.query(Job.id)
        .filter(
            Job.type == JobType.IMAGE_DUPLICATES,
            Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING]),
        )
        .first()
    )
    if already:
        raise HTTPException(409, "A pHash extraction is already running")

    missing_q = db.query(func.count(ImageFile.id)).filter(
        ImageFile.phash.is_(None),
        ImageFile.status != ImageStatus.QUARANTINED,
    )
    if library_id is not None:
        missing_q = missing_q.filter(ImageFile.library_id == library_id)
    missing = missing_q.scalar()

    job = Job(type=JobType.IMAGE_DUPLICATES, status=JobStatus.PENDING, library_id=library_id)
    db.add(job)
    db.commit()
    db.refresh(job)

    from app.queue import enqueue
    from app.services.image_extract import extract_image_phash

    await enqueue(job.id, extract_image_phash, library_id, job.id)
    return {"job_id": job.id, "missing": missing}


@router.post("/scan-content", status_code=202)
async def scan_image_content_endpoint(
    library_id: int | None = Query(None),
    db: Session = Depends(get_db),
):
    """On-demand NudeNet scan for images with no detections yet — Content Review
    calls this (no library_id → all image libraries), polls the job, then
    re-reads its filtered list."""
    if library_id is not None and not db.get(ImageLibrary, library_id):
        raise HTTPException(404, "Library not found")
    already = (
        db.query(Job.id)
        .filter(
            Job.type == JobType.IMAGE_CONTENT_SCAN,
            Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING]),
        )
        .first()
    )
    if already:
        raise HTTPException(409, "A content scan is already running")

    missing_q = db.query(func.count(ImageFile.id)).filter(
        ImageFile.status != ImageStatus.QUARANTINED,
        ImageFile.content_scanned_at.is_(None),
    )
    if library_id is not None:
        missing_q = missing_q.filter(ImageFile.library_id == library_id)
    missing = missing_q.scalar()

    job = Job(type=JobType.IMAGE_CONTENT_SCAN, status=JobStatus.PENDING, library_id=library_id)
    db.add(job)
    db.commit()
    db.refresh(job)

    from app.queue import enqueue
    from app.services.image_extract import scan_image_content

    await enqueue(job.id, scan_image_content, library_id, job.id)
    return {"job_id": job.id, "missing": missing}


@router.post("/quarantine-bulk", status_code=200)
def quarantine_bulk(body: BulkQuarantineRequest, db: Session = Depends(get_db)):
    moved = moved_bytes = 0
    for image_id in body.ids:
        f = db.get(ImageFile, image_id)
        if not f or f.status == ImageStatus.QUARANTINED:
            continue
        if not os.path.exists(f.path):
            continue
        move_to_quarantine(f)
        moved += 1
        moved_bytes += f.size or 0
    db.commit()
    # Quarantine is the image twin of `_originals/`: credited when the file leaves the library.
    stats.record_removal("image", moved, moved_bytes)
    return {"moved": moved}


@router.post("/restore-bulk", status_code=200)
def restore_bulk(body: BulkQuarantineRequest, db: Session = Depends(get_db)):
    restored = 0
    sizes: list[int] = []
    for image_id in body.ids:
        f = db.get(ImageFile, image_id)
        if not f or f.status != ImageStatus.QUARANTINED:
            continue
        original_dir = os.path.dirname(os.path.dirname(f.path))  # up from _quarantine/
        dest = os.path.join(original_dir, f.filename)
        if os.path.exists(dest):
            continue
        shutil.move(f.path, dest)
        f.path = dest
        f.status = ImageStatus.SCANNED
        restored += 1
        sizes.append(f.size or 0)
    db.commit()
    for size in sizes:
        stats.record_restore("image", size, None)
    return {"restored": restored}


@router.post("/delete-bulk", status_code=200)
def delete_bulk(body: BulkQuarantineRequest, db: Session = Depends(get_db)):
    deleted = removed_files = removed_bytes = 0
    for image_id in body.ids:
        f = db.get(ImageFile, image_id)
        if not f:
            continue
        parent_dir = os.path.dirname(f.path)
        if os.path.exists(f.path):
            # A quarantined image was already credited when it was quarantined.
            if f.status != ImageStatus.QUARANTINED:
                removed_files += 1
                removed_bytes += f.size or 0
            os.remove(f.path)
        thumb = os.path.join(THUMBNAIL_DIR, f"{image_id}.jpg")
        if os.path.exists(thumb):
            os.remove(thumb)
        db.query(ImageDetection).filter(ImageDetection.image_id == image_id).delete()
        db.delete(f)
        deleted += 1
        if os.path.basename(parent_dir) == "_quarantine":
            try:
                os.rmdir(parent_dir)
            except OSError:
                pass
    db.commit()
    stats.record_removal("image", removed_files, removed_bytes)
    return {"deleted": deleted}


@router.get("/{image_id}/thumbnail")
async def get_thumbnail(image_id: int):
    # No Depends(get_db): first-view generation is a blocking decode, and a grid
    # fires one request per card — holding a pooled connection across that is how
    # the pool gets exhausted. Read the path from a short-lived session, close it,
    # then generate with no connection held (same as GET /files/{id}/thumbnail).
    db = SessionLocal()
    try:
        f = db.get(ImageFile, image_id)
        if not f:
            raise HTTPException(404, "Image not found")
        path = f.path
    finally:
        db.close()

    thumb = await run_in_threadpool(get_or_create_image_thumbnail, image_id, path)
    if thumb is None:
        raise HTTPException(404, "Thumbnail not available")
    return FileResponse(thumb, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.get("/{image_id}/full")
async def get_full(image_id: int):
    # No Depends(get_db): a HEIC/HEIF decode is blocking, so read the path, close the
    # session, then decode with no connection held (same rule as the thumbnail route).
    db = SessionLocal()
    try:
        f = db.get(ImageFile, image_id)
        if not f:
            raise HTTPException(404, "Image not found")
        path = f.path
    finally:
        db.close()
    if not os.path.exists(path):
        raise HTTPException(404, "File not found on disk")
    headers = {"Cache-Control": "no-store"}
    if is_heif(path):
        try:
            content = await run_in_threadpool(render_jpeg, path)
        except ValueError:
            raise HTTPException(422, "Could not decode this image") from None
        return Response(content, media_type="image/jpeg", headers=headers)
    if os.path.splitext(path)[1].lower() == AVIF_EXTENSION:
        return FileResponse(path, media_type="image/avif", headers=headers)
    return FileResponse(path, headers=headers)


@router.post("/{image_id}/quarantine", status_code=200)
def quarantine_image(image_id: int, db: Session = Depends(get_db)):
    f = db.get(ImageFile, image_id)
    if not f:
        raise HTTPException(404, "Image not found")
    if f.status == ImageStatus.QUARANTINED:
        raise HTTPException(409, "Image is already quarantined")
    if not os.path.exists(f.path):
        raise HTTPException(404, "File not found on disk")

    move_to_quarantine(f)
    size = f.size or 0
    db.commit()
    stats.record_removal("image", 1, size)
    return {"message": "Quarantined"}


@router.post("/{image_id}/restore", status_code=200)
def restore_image(image_id: int, db: Session = Depends(get_db)):
    f = db.get(ImageFile, image_id)
    if not f:
        raise HTTPException(404, "Image not found")
    if f.status != ImageStatus.QUARANTINED:
        raise HTTPException(409, "Image is not quarantined")

    original_dir = os.path.dirname(os.path.dirname(f.path))  # up from _quarantine/
    dest = os.path.join(original_dir, f.filename)
    if os.path.exists(dest):
        raise HTTPException(
            409, f"A file named {f.filename} already exists at the original location"
        )

    shutil.move(f.path, dest)
    f.path = dest
    f.status = ImageStatus.SCANNED
    size = f.size or 0
    db.commit()
    stats.record_restore("image", size, None)
    return {"message": "Restored"}


@router.delete("/{image_id}", status_code=204)
def delete_image(image_id: int, db: Session = Depends(get_db)):
    f = db.get(ImageFile, image_id)
    if not f:
        raise HTTPException(404, "Image not found")
    parent_dir = os.path.dirname(f.path)
    size = 0
    if os.path.exists(f.path):
        # A quarantined image was already credited when it was quarantined.
        size = 0 if f.status == ImageStatus.QUARANTINED else (f.size or 0)
        os.remove(f.path)
    forget_image_row(db, f)
    db.commit()
    if size:
        stats.record_removal("image", 1, size)
    if os.path.basename(parent_dir) == "_quarantine":
        try:
            os.rmdir(parent_dir)
        except OSError:
            pass
