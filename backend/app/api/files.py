import asyncio
import os

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, Response, StreamingResponse
from sqlalchemy import func
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.database import SessionLocal, get_db
from app.models.file import File
from app.services.scanner import get_or_create_thumbnail

router = APIRouter(prefix="/files", tags=["files"])


@router.get("/stream")
async def stream_files(library_id: int | None = Query(None)):
    """SSE stream that pushes a cheap signature of `files` state — callers diff
    it against their last-seen value and refetch their own file list on change.
    Signature changes on any insert, delete, or update (including in-place
    field changes like a rescan after Compress/Toolbox/restore), because it's
    computed from current DB state rather than emitted by whichever endpoint
    happened to cause the change — no call site anywhere has to remember to
    signal this stream."""

    async def generate():
        last_payload = None
        idle_ticks = 0
        while True:

            def _compute_signature():
                db = SessionLocal()
                try:
                    q = db.query(func.count(File.id), func.max(File.id), func.max(File.updated_at))
                    if library_id is not None:
                        q = q.filter(File.library_id == library_id)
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


@router.get("/{file_id}/thumbnail")
async def get_thumbnail(file_id: int):
    # Deliberately no Depends(get_db) here: generation (below) can take up to
    # the ffmpeg timeout on a cache miss, and holding a pooled connection for
    # that whole span while a page fires one thumbnail request per row is how
    # the connection pool (size 5 + overflow 10) gets exhausted, 504'ing every
    # other route in the app until it frees up. Grab just the path from a
    # short-lived session, close it, then do the blocking work with no
    # connection held.
    db = SessionLocal()
    try:
        f = db.get(File, file_id)
        if not f:
            raise HTTPException(404, "File not found")
        path = f.path
    finally:
        db.close()

    thumb = await run_in_threadpool(get_or_create_thumbnail, file_id, path)
    if thumb is None:
        raise HTTPException(404, "Thumbnail not available")
    return FileResponse(thumb, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.get("/{file_id}/stream")
def stream_file(file_id: int, db: Session = Depends(get_db)):
    f = db.get(File, file_id)
    if not f:
        raise HTTPException(404, "File not found")
    if not os.path.exists(f.path):
        raise HTTPException(404, "File not found on disk")
    return FileResponse(f.path, headers={"Cache-Control": "no-store"})


@router.get("/{file_id}/subtitle")
def get_subtitle(file_id: int, db: Session = Depends(get_db)):
    f = db.get(File, file_id)
    if not f:
        raise HTTPException(404, "File not found")
    from app.services.subtitle_service import find_and_serve_vtt

    vtt = find_and_serve_vtt(f.path)
    if vtt is None:
        raise HTTPException(404, "No subtitle found")
    return Response(content=vtt, media_type="text/vtt; charset=utf-8")


@router.get("/{file_id}/subtitle-tracks")
def get_subtitle_tracks(file_id: int, db: Session = Depends(get_db)):
    f = db.get(File, file_id)
    if not f:
        raise HTTPException(404, "File not found")
    from urllib.parse import quote

    from app.services.subtitle_service import find_all_subtitle_tracks

    tracks = find_all_subtitle_tracks(f.path)
    return [
        {
            "label": t["label"],
            "lang": t["lang"],
            "hearing_impaired": t["hearing_impaired"],
            "machine_made": t["machine_made"],
            "url": f"/api/subtitles/vtt?path={quote(t['path'])}",
        }
        for t in tracks
    ]
