import json

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from app.api.files import _to_file_read
from app.database import SessionLocal
from app.models.file import File
from app.models.job import Job, JobStatus, JobType
from app.queue import enqueue
from app.services.compress_estimator import CONSTANTS
from app.services.compressor import (
    AUDIO_MODES,
    AUDIO_QUALITY_KBPS,
    RESOLUTION_PRESETS,
    AudioOptions,
    get_available_codecs,
    get_resolution_presets,
    run_compress_job,
)
from app.services.encoder import family_for_codec_target
from app.services.stream_cache import WEB_SAFE_AUDIO_CODECS

router = APIRouter()


class CompressStartRequest(BaseModel):
    file_ids: list[int]
    codec: str = "hevc"
    crf: int = 28
    speed: str = "medium"
    keep_original: bool = True
    max_resolution: str | None = None  # RESOLUTION_PRESETS key, or None/"original" for no cap
    # What happens to each audio track: "auto" (copy what browsers play, convert the rest to
    # AAC), "copy" (never touch audio) or "reencode" (convert every track to AAC).
    audio_mode: str = "auto"
    audio_quality: str = "medium"  # a key of AUDIO_QUALITY_KBPS
    audio_stereo: bool = False  # also fold surround tracks to two channels (converted tracks)


@router.get("/compress/audio-options")
def audio_options():
    """The audio choices Compress offers, and the codecs Auto leaves alone."""
    return {
        "modes": list(AUDIO_MODES),
        "qualities": [{"id": k, "kbps": v} for k, v in AUDIO_QUALITY_KBPS.items()],
        "web_safe_codecs": sorted(WEB_SAFE_AUDIO_CODECS),
    }


@router.get("/compress/estimator")
def estimator():
    """The constants behind the size estimate and the encoder family each codec resolves to."""
    return {"constants": CONSTANTS, "families": family_for_codec_target()}


@router.get("/compress/codecs")
def list_codecs():
    return get_available_codecs()


@router.get("/compress/resolutions")
def list_resolutions():
    return get_resolution_presets()


@router.get("/compress/library-files")
def library_files(library_id: int = Query(...)):
    """Return all files in a library, no pagination cap."""
    db = SessionLocal()
    try:
        files = db.query(File).filter(File.library_id == library_id).order_by(File.filename).all()
        return [_to_file_read(f) for f in files]
    finally:
        db.close()


@router.post("/compress/start")
async def start_compress(req: CompressStartRequest):
    if not req.file_ids:
        raise HTTPException(422, "No files specified")
    if req.max_resolution and req.max_resolution not in RESOLUTION_PRESETS:
        raise HTTPException(422, "Unknown max_resolution preset")
    max_resolution = RESOLUTION_PRESETS.get(req.max_resolution) if req.max_resolution else None
    if req.audio_mode not in AUDIO_MODES:
        raise HTTPException(422, "Unknown audio mode")
    if req.audio_quality not in AUDIO_QUALITY_KBPS:
        raise HTTPException(422, "Unknown audio quality")
    audio = AudioOptions(req.audio_mode, req.audio_quality, req.audio_stereo)

    db = SessionLocal()
    try:
        files = db.query(File).filter(File.id.in_(req.file_ids)).all()
        if len(files) != len(req.file_ids):
            raise HTTPException(422, "One or more file IDs not found")

        video_paths = [f.path for f in files]
        # Derive library_id from first file (all files should share one library)
        library_id = files[0].library_id if files else None

        settings = json.dumps(
            {
                "codec": req.codec,
                "crf": req.crf,
                "speed": req.speed,
                "keep_original": req.keep_original,
                "max_resolution": req.max_resolution,
                "audio_mode": req.audio_mode,
                "audio_quality": req.audio_quality,
                "audio_stereo": req.audio_stereo,
            }
        )
        job = Job(
            type=JobType.COMPRESS,
            status=JobStatus.PENDING,
            library_id=library_id,
            settings=settings,
            total_files=len(video_paths),
        )
        db.add(job)
        db.commit()
        db.refresh(job)
        job_id = job.id
    finally:
        db.close()

    await enqueue(
        job_id,
        run_compress_job,
        job_id,
        video_paths,
        req.codec,
        req.crf,
        req.speed,
        req.keep_original,
        max_resolution,
        audio,
    )

    return {"job_id": job_id}
