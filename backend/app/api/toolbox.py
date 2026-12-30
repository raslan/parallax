import json

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.database import SessionLocal
from app.models.file import File
from app.models.job import Job, JobStatus, JobType
from app.queue import enqueue
from app.services.job_files import ClaimedFile, commit_with_files
from app.services.toolbox import run_toolbox_job

router = APIRouter()


class ToolboxStartRequest(BaseModel):
    file_ids: list[int]
    trim_start: float = Field(0, ge=0)
    trim_end: float = Field(0, ge=0)
    audio_channel: str | None = None
    rotate_deg: int | None = None
    normalize: bool = False
    repair_audio: bool = False  # replace unreadable parts of the audio with silence
    faststart: bool = False
    sync_offset_ms: float | None = None
    keep_original: bool = True


@router.post("/toolbox/start")
async def start_toolbox(req: ToolboxStartRequest):
    if not req.file_ids:
        raise HTTPException(422, "No files specified")

    if req.audio_channel not in (None, "auto", "left", "right"):
        raise HTTPException(422, "audio_channel must be one of: auto, left, right")
    if req.rotate_deg not in (None, 90, 180, 270):
        raise HTTPException(422, "rotate_deg must be one of: 90, 180, 270")

    has_fix = (
        req.trim_start > 0
        or req.trim_end > 0
        or req.audio_channel is not None
        or req.rotate_deg is not None
        or req.normalize
        or req.repair_audio
        or req.faststart
        or req.sync_offset_ms is not None
    )
    if not has_fix:
        raise HTTPException(422, "No fix selected")

    db = SessionLocal()
    try:
        files = db.query(File).filter(File.id.in_(req.file_ids)).all()
        if len(files) != len(req.file_ids):
            raise HTTPException(422, "One or more file IDs not found")

        if len({f.library_id for f in files}) != 1:
            raise HTTPException(422, "All files must belong to one library")
        if req.trim_start > 0 or req.trim_end > 0:
            for f in files:
                if f.duration is not None and req.trim_start + req.trim_end >= f.duration:
                    raise HTTPException(422, f"Trim leaves nothing of {f.filename}")

        video_paths = [f.path for f in files]
        library_id = files[0].library_id

        settings = {
            "trim_start": req.trim_start,
            "trim_end": req.trim_end,
            "audio_channel": req.audio_channel,
            "rotate_deg": req.rotate_deg,
            "normalize": req.normalize,
            "repair_audio": req.repair_audio,
            "faststart": req.faststart,
            "sync_offset_ms": req.sync_offset_ms,
            # Stored here so a CPU retry rebuilt from this row keeps the same choice; a job
            # created before this key existed defaults to True, the route's own default.
            "keep_original": req.keep_original,
        }
        job = Job(
            type=JobType.TOOLBOX_FIX,
            status=JobStatus.PENDING,
            library_id=library_id,
            settings=json.dumps(settings),
            total_files=len(video_paths),
        )
        held = [ClaimedFile(f.id, f.path, f.size or 0, f.codec_name) for f in files]
        job_id = commit_with_files(db, job, "video", held)
    finally:
        db.close()

    await enqueue(job_id, run_toolbox_job, job_id, video_paths, settings, req.keep_original)

    return {"job_id": job_id}
