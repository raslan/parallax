import asyncio
import logging
import os
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Query as OrmQuery
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.utils import active_job_exists
from app.database import SessionLocal, get_db
from app.models.image import ImageDetection, ImageFile
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.schemas import (
    ImageDetectionRead,
    ImageRead,
    LiveClip,
    LiveClipsRequest,
    LiveClipsResponse,
)
from app.services import job_files, live_photo, stats, thumbs
from app.services.image_extract import extract_image_phash, pending_images, scan_image_content
from app.services.image_formats import AVIF_EXTENSION, is_heif, render_jpeg
from app.services.image_replace import set_aside_image
from app.services.live_photo import ClipInfo
from app.services.scope import Scope, resolve_scope


class RemoveImagesRequest(BaseModel):
    ids: list[int]


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/images", tags=["images"])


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
    have = thumbs.present("image")
    return [_to_image_read(f, detections.get(f.id, []), have) for f in q.order_by(order).all()]


def _to_image_read(f: ImageFile, detections: list[ImageDetectionRead], have: set[int]) -> ImageRead:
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
        has_thumbnail=f.id in have,
        detections=detections,
    )


def _image_scope(
    db: Session, library_id: int | None, folder: str | None, recurse: bool | None
) -> Scope | None:
    library = db.get(ImageLibrary, library_id) if library_id is not None else None
    if library_id is not None and not library:
        raise HTTPException(404, "Library not found")
    if folder is None:
        return None
    if library is None:
        raise HTTPException(400, "A folder needs its library")
    try:
        return resolve_scope(library.path, folder, recurse)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


@router.post("/extract-phash", status_code=202)
async def extract_image_phash_endpoint(
    library_id: int | None = Query(None),
    folder: str | None = None,
    recurse: bool | None = None,
    db: Session = Depends(get_db),
):
    """On-demand pHash extraction for images that lack it. The Duplicates page
    calls this, polls the job, then re-reads the fingerprints and compares
    them itself."""
    scope = _image_scope(db, library_id, folder, recurse)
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

    missing = len(pending_images(db, ImageFile.phash.is_(None), library_id, scope))

    job = Job(type=JobType.IMAGE_DUPLICATES, status=JobStatus.PENDING, library_id=library_id)
    db.add(job)
    db.commit()
    db.refresh(job)

    from app.queue import enqueue

    await enqueue(job.id, extract_image_phash, library_id, job.id, scope)
    return {"job_id": job.id, "missing": missing}


@router.post("/warm-thumbnails", status_code=202)
async def warm_image_thumbnails_endpoint(
    library_id: int = Query(...),
    folder: str | None = None,
    recurse: bool | None = None,
    db: Session = Depends(get_db),
):
    """Make the thumbnails the images in scope are missing, in the background."""
    scope = _image_scope(db, library_id, folder, recurse)
    if active_job_exists(db, library_id, JobType.THUMBNAIL_WARM):
        raise HTTPException(409, "Thumbnails are already being made for this library")
    from app.services.thumb_warm import warm

    job = Job(type=JobType.THUMBNAIL_WARM, status=JobStatus.PENDING, library_id=library_id)
    db.add(job)
    db.commit()
    db.refresh(job)

    from app.queue import enqueue

    await enqueue(job.id, warm, "image", library_id, scope, job.id)
    return {"job_id": job.id, "message": "Making thumbnails queued"}


@router.post("/scan-content", status_code=202)
async def scan_image_content_endpoint(
    library_id: int | None = Query(None),
    folder: str | None = None,
    recurse: bool | None = None,
    db: Session = Depends(get_db),
):
    """On-demand NudeNet scan for images with no detections yet. A detection
    filter's scan bar calls this, polls the job, then
    re-reads the detections."""
    scope = _image_scope(db, library_id, folder, recurse)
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

    missing = len(pending_images(db, ImageFile.content_scanned_at.is_(None), library_id, scope))

    job = Job(type=JobType.IMAGE_CONTENT_SCAN, status=JobStatus.PENDING, library_id=library_id)
    db.add(job)
    db.commit()
    db.refresh(job)

    from app.queue import enqueue

    await enqueue(job.id, scan_image_content, library_id, job.id, scope)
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


@router.post("/remove", status_code=200, summary="Move images to Originals")
def remove_images(body: RemoveImagesRequest, db: Session = Depends(get_db)):
    """Take images out of the library, keeping each file (and a Live Photo's clip) in Originals."""
    job_files.refuse_busy("image", body.ids)
    clips = _clips_for(db, body.ids, lambda f: True)
    moved = moved_bytes = 0
    failed: list[str] = []
    for image_id in body.ids:
        f = db.get(ImageFile, image_id)
        if not f or not os.path.exists(f.path):
            continue
        name, size = f.filename, f.size or 0
        clip = _moving(clips.get(f.path))
        try:
            set_aside_image(db, f, clip)
        except OSError:
            failed.append(name)
            continue
        moved += 1
        moved_bytes += size + (clip.size if clip else 0)
    stats.record_removal("image", moved, moved_bytes)
    if failed:
        raise HTTPException(
            500,
            f"Could not move {', '.join(failed)}. They were left as they were; "
            "everything else was done.",
        )
    return {"moved": moved}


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

    thumb = await run_in_threadpool(thumbs.get, "image", image_id, path)
    if thumb is None:
        raise HTTPException(404, "Thumbnail not available")
    return FileResponse(thumb, media_type="image/webp", headers={"Cache-Control": "no-store"})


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
