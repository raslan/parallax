import asyncio
import logging
import os
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel
from sqlalchemy import asc, desc, func, nullslast
from sqlalchemy.orm import Query as OrmQuery
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.database import DATA_DIR, SessionLocal, get_db
from app.models.image import ImageDetection, ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.schemas import (
    ImageDetectionRead,
    ImageRead,
    LiveClip,
    LiveClipsRequest,
    LiveClipsResponse,
)
from app.services import live_photo, stats
from app.services.image_formats import AVIF_EXTENSION, is_heif, render_jpeg
from app.services.image_quarantine import (
    RestoreConflict,
    ResultChanged,
    delete_image_files,
    forget_image_row,
    move_to_quarantine,
    restore_swapping,
)
from app.services.image_scanner import get_or_create_image_thumbnail
from app.services.live_photo import ClipInfo


class BulkQuarantineRequest(BaseModel):
    ids: list[int]


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/images", tags=["images"])

THUMBNAIL_DIR = os.path.join(DATA_DIR, "image-thumbnails")

_SORT_COLUMNS = {
    "filename": ImageFile.filename,
    "size": ImageFile.size,
    # The content date; a photo with no embedded date is placed by its mtime, as in Observatory.
    "date": func.coalesce(ImageFile.exif_date, ImageFile.file_mtime),
    "created_at": ImageFile.created_at,
    "file_mtime": ImageFile.file_mtime,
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


def _detections_of(q: OrmQuery, db: Session) -> dict[int, list[ImageDetectionRead]]:
    """The detections of every image `q` matches, by image id. One query for the whole list,
    with the ids as a subquery so no list of them is ever bound as parameters."""
    rows = (
        db.query(ImageDetection)
        .filter(ImageDetection.image_id.in_(q.with_entities(ImageFile.id)))
        .order_by(ImageDetection.id)
    )
    found: dict[int, list[ImageDetectionRead]] = defaultdict(list)
    for r in rows:
        found[r.image_id].append(ImageDetectionRead.model_validate(r))
    return found


def _image_reads(q: OrmQuery, order, db: Session) -> list[ImageRead]:
    """Every image `q` matches, in `order`. The lists are never paged: the pages need all of
    them and virtualise what they draw."""
    detections = _detections_of(q, db)
    return [_to_image_read(f, detections.get(f.id, [])) for f in q.order_by(order).all()]


def _to_image_read(f: ImageFile, detections: list[ImageDetectionRead]) -> ImageRead:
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
        detections=detections,
    )


@router.get("", response_model=list[ImageRead])
def list_images(
    library_id: int | None = Query(None),
    status: str | None = Query(None),
    has_detections: str | None = Query(None),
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
    return _image_reads(q, order, db)


@router.get("/quarantined", response_model=list[ImageRead])
def list_quarantined(db: Session = Depends(get_db)):
    q = db.query(ImageFile).filter(ImageFile.status == ImageStatus.QUARANTINED)
    return _image_reads(q, ImageFile.filename, db)


@router.get("/detections", response_model=list[ImageRead])
def filter_by_detections(
    labels: str = Query(..., description="Comma-separated NudeNet labels"),
    min_confidence: float = Query(0.7, ge=0.0, le=1.0),
    exclude: bool = Query(False, description="Return images that do NOT match the criteria"),
    library_id: int | None = Query(None),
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

    return _image_reads(q, ImageFile.filename, db)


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


_ID_CHUNK = 500  # ids per IN query, well under SQLite's variable limit


def _paths_for(db: Session, ids: list[int], wanted=lambda f: True) -> dict[str, int]:
    """`{path: id}` of the existing rows among `ids` that `wanted(row)` accepts.

    One `IN` query per 500 ids; ids that do not exist are left out.
    """
    paths: dict[str, int] = {}
    for start in range(0, len(ids), _ID_CHUNK):
        rows = db.query(ImageFile).filter(ImageFile.id.in_(ids[start : start + _ID_CHUNK])).all()
        for f in rows:
            if wanted(f):
                paths[f.path] = f.id
    return paths


def _clips_for(db: Session, ids: list[int], wanted) -> dict[str, ClipInfo]:
    """Paired Live Photo clips of the rows `wanted(row)` accepts, in chunked exiftool calls.

    Ends the read transaction before the (blocking) exiftool call, so no connection is held
    across it; the caller then mutates and commits.
    """
    paths = list(_paths_for(db, ids, lambda f: wanted(f) and os.path.exists(f.path)))
    db.rollback()
    return live_photo.find_clips(paths) if paths else {}


def _moving(clip: ClipInfo | None) -> ClipInfo | None:
    """A shared clip (a sibling photo still uses it) never moves with a photo."""
    return None if clip is None or clip.shared else clip


def _raise_if_failed(failed: list[str], verb: str) -> None:
    """After a bulk route committed what completed: report the files that could not be handled."""
    if failed:
        raise HTTPException(
            500,
            f"Could not {verb} {', '.join(failed)}. They were left as they were; "
            "everything else was done.",
        )


@router.post(
    "/live-clips",
    response_model=LiveClipsResponse,
    summary="Find the Live Photo clips paired with images",
)
async def live_clips(body: LiveClipsRequest):
    """Which of the given images are Live Photos, and the short video clip each one carries.

    Send up to 500 image ids. The answer maps an id to the clip's file name, its size in bytes
    and whether another photo in the same folder shares that clip. Images without a clip, and
    ids that do not exist, are left out.
    """
    # No Depends(get_db): finding clips runs exiftool, which blocks. Read the paths from a
    # short-lived session, close it, then look with no connection held.
    db = SessionLocal()
    try:
        paths = _paths_for(db, body.ids)
    finally:
        db.close()

    found = await run_in_threadpool(live_photo.find_clips, list(paths)) if paths else {}
    return LiveClipsResponse(
        clips={
            paths[path]: LiveClip(
                clip_name=os.path.basename(c.path), clip_size=c.size, shared=c.shared
            )
            for path, c in found.items()
        }
    )


@router.post("/quarantine-bulk", status_code=200)
def quarantine_bulk(body: BulkQuarantineRequest, db: Session = Depends(get_db)):
    clips = _clips_for(db, body.ids, lambda f: f.status != ImageStatus.QUARANTINED)
    moved = moved_bytes = 0
    failed: list[str] = []
    for image_id in body.ids:
        f = db.get(ImageFile, image_id)
        if not f or f.status == ImageStatus.QUARANTINED:
            continue
        if not os.path.exists(f.path):
            continue
        clip = _moving(clips.get(f.path))
        try:
            move_to_quarantine(f, clip)
        except OSError:
            failed.append(f.filename)
            continue
        moved += 1
        moved_bytes += (f.size or 0) + (clip.size if clip else 0)
    db.commit()
    # Quarantine is the image twin of `_originals/`: credited when the file leaves the library.
    stats.record_removal("image", moved, moved_bytes)
    _raise_if_failed(failed, "move")
    return {"moved": moved}


@router.post("/restore-bulk", status_code=200)
def restore_bulk(body: BulkQuarantineRequest, db: Session = Depends(get_db)):
    clips = _clips_for(db, body.ids, lambda f: f.status == ImageStatus.QUARANTINED)
    restored = skipped = 0
    refunds: list[tuple[int, int | None]] = []
    failed: list[str] = []
    for image_id in body.ids:
        f = db.get(ImageFile, image_id)
        if not f or f.status != ImageStatus.QUARANTINED:
            continue
        size = f.size or 0
        try:
            _, clip_bytes, replaced = restore_swapping(db, f, _moving(clips.get(f.path)))
        except RestoreConflict:
            skipped += 1
            continue
        except OSError:
            db.rollback()
            failed.append(f.filename)
            continue
        restored += 1
        refunds.append((size + clip_bytes, replaced))
    for size, replaced in refunds:
        stats.record_restore("image", size, replaced)
    _raise_if_failed(failed, "restore")
    return {"restored": restored, "skipped": skipped}


@router.post("/delete-bulk", status_code=200)
def delete_bulk(body: BulkQuarantineRequest, db: Session = Depends(get_db)):
    clips = _clips_for(db, body.ids, lambda f: True)
    deleted = removed_files = removed_bytes = 0
    failed: list[str] = []
    for image_id in body.ids:
        f = db.get(ImageFile, image_id)
        if not f:
            continue
        parent_dir = os.path.dirname(f.path)
        # A photo already gone from disk gets no clip lookup (`_clips_for` skips it), so a
        # clip left beside it stays put: it cannot be proven paired, which fails safe.
        on_disk = os.path.exists(f.path)
        size = f.size or 0
        quarantined = f.status == ImageStatus.QUARANTINED
        try:
            clip_bytes = delete_image_files(f, clips.get(f.path))
        except OSError:
            failed.append(f.filename)
            if not on_disk or os.path.exists(f.path):
                continue  # the photo is still there: leave its row as it was
            clip_bytes = 0  # the photo went but its clip would not: drop the row, report it
        # A quarantined image (and its clip) was already credited when it was quarantined.
        if on_disk and not quarantined:
            removed_files += 1
            removed_bytes += size + clip_bytes
        thumb = os.path.join(THUMBNAIL_DIR, f"{image_id}.jpg")
        try:
            if os.path.exists(thumb):
                os.remove(thumb)
        except OSError:
            # The photo is already gone: a stuck thumbnail must not abort the route or the commit.
            logger.warning("Could not remove thumbnail %s", thumb)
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
    _raise_if_failed(failed, "delete")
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


@router.get("/{image_id}/live", summary="Stream a Live Photo's clip")
async def get_live_clip(image_id: int):
    """The short clip paired with a Live Photo, for the viewer. 404 when the image has none."""
    db = SessionLocal()
    try:
        f = db.get(ImageFile, image_id)
        if not f:
            raise HTTPException(404, "Image not found")
        path = f.path
    finally:
        db.close()
    clip = await run_in_threadpool(live_photo.find_clip, path) if os.path.exists(path) else None
    if clip is None:
        raise HTTPException(404, "This image has no Live Photo clip")
    return FileResponse(
        clip.path, media_type="video/quicktime", headers={"Cache-Control": "no-store"}
    )


@router.post("/{image_id}/quarantine", status_code=200)
def quarantine_image(image_id: int, db: Session = Depends(get_db)):
    f = db.get(ImageFile, image_id)
    if not f:
        raise HTTPException(404, "Image not found")
    if f.status == ImageStatus.QUARANTINED:
        raise HTTPException(409, "Image is already quarantined")
    if not os.path.exists(f.path):
        raise HTTPException(404, "File not found on disk")

    path = f.path  # read before the rollback expires `f`
    db.rollback()  # ends the read transaction: no connection is held across exiftool
    clip = _moving(live_photo.find_clip(path))
    move_to_quarantine(f, clip)
    size = (f.size or 0) + (clip.size if clip else 0)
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

    path = f.path  # read before the rollback expires `f`
    db.rollback()  # ends the read transaction: no connection is held across exiftool
    clip = _moving(live_photo.find_clip(path))
    size = f.size or 0
    try:
        _, clip_bytes, replaced = restore_swapping(db, f, clip)
    except ResultChanged as e:
        raise HTTPException(
            409,
            f"The file {e.name} was changed after Parallax made it, so it was not replaced. "
            "Delete or rename it first, or restore its newer original first.",
        ) from None
    except RestoreConflict as e:
        raise HTTPException(
            409, f"A file named {e.name} already exists at the original location"
        ) from None
    stats.record_restore("image", size + clip_bytes, replaced)
    return {"message": "Restored"}


@router.delete("/{image_id}", status_code=204)
def delete_image(image_id: int, db: Session = Depends(get_db)):
    f = db.get(ImageFile, image_id)
    if not f:
        raise HTTPException(404, "Image not found")
    path = f.path
    parent_dir = os.path.dirname(path)
    on_disk = os.path.exists(path)
    # Everything the route needs from the row, read before the rollback expires it.
    credit = on_disk and f.status != ImageStatus.QUARANTINED
    size = f.size or 0
    db.rollback()  # ends the read transaction: no connection is held across exiftool
    # A quarantined image (and its clip) was already credited when it was quarantined.
    clip = live_photo.find_clip(path) if on_disk else None
    clip_bytes = delete_image_files(f, clip)
    size = size + clip_bytes if credit else 0
    forget_image_row(db, f)
    db.commit()
    if size:
        stats.record_removal("image", 1, size)
    if os.path.basename(parent_dir) == "_quarantine":
        try:
            os.rmdir(parent_dir)
        except OSError:
            pass
