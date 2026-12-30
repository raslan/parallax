import json
import os

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import SessionLocal, get_db
from app.models.file import File
from app.models.job import Job, JobStatus, JobType
from app.queue import enqueue
from app.services.audio_combine import OWN_START_FORMATS
from app.services.audio_mix import same_language
from app.services.compress_audio import AUDIO_MODES, AUDIO_QUALITY_KBPS, AudioOptions
from app.services.compressor import (
    COPY_VIDEO,
    RESOLUTION_PRESETS,
    get_resolution_presets,
    run_compress_job,
)
from app.services.encoder import family_for_codec_target, get_available_codecs
from app.services.job_files import ClaimedFile, commit_with_files
from app.services.stream_cache import WEB_SAFE_AUDIO_CODECS

router = APIRouter()


class CompressStartRequest(BaseModel):
    file_ids: list[int]
    codec: str = "hevc"  # or "copy": leave the video as it is and apply only the audio choices
    crf: int = 28
    speed: str = "medium"
    keep_original: bool = True
    max_resolution: str | None = None  # RESOLUTION_PRESETS key, or None/"original" for no cap
    # What happens to each audio track: "auto" (copy what browsers play, convert the rest to
    # AAC), "copy" (never touch audio) or "reencode" (convert every track to AAC).
    audio_mode: str = "auto"
    audio_quality: str = "medium"
    audio_stereo: bool = False  # also fold surround tracks to two channels (converted tracks)
    # Mix a file's audio tracks into one when they all share a language; others keep theirs.
    combine_audio: bool = False
    # Convert every track, whatever the mode, with silence where the audio cannot be read.
    repair_audio: bool = False


class CombinePreviewRequest(BaseModel):
    file_ids: list[int]


class CombinePreview(BaseModel):
    combine_ids: list[int]
    skipped_ids: list[int]  # two or more tracks, in different languages


@router.post("/compress/combine-preview", response_model=CombinePreview)
def combine_preview(req: CombinePreviewRequest, db: Session = Depends(get_db)):
    """Which of these files "combine audio tracks" would combine, going by their last scan. A file
    with one track, not scanned yet, or of a kind that cannot be combined in sync is in neither
    list."""
    combine_ids: list[int] = []
    skipped_ids: list[int] = []
    rows = db.query(File.id, File.audio_tracks, File.container).filter(File.id.in_(req.file_ids))
    for file_id, stored, container in rows.order_by(File.id):
        tags = [t.get("language") for t in json.loads(stored or "[]")]
        if len(tags) > 1 and not same_language(tags):
            skipped_ids.append(file_id)
        elif len(tags) > 1 and container not in OWN_START_FORMATS:
            combine_ids.append(file_id)
    return CombinePreview(combine_ids=combine_ids, skipped_ids=skipped_ids)


@router.get("/compress/audio-options")
def audio_options():
    """The audio choices Compress offers, and the codecs Auto leaves alone."""
    return {
        "modes": list(AUDIO_MODES),
        "qualities": [{"id": k, "kbps": v} for k, v in AUDIO_QUALITY_KBPS.items()],
        "web_safe_codecs": sorted(WEB_SAFE_AUDIO_CODECS),
    }


@router.get("/compress/encoder-families")
def encoder_families():
    """The encoder family ("nvenc", "qsv", "vaapi", "amf" or "software") each output codec resolves
    to on this machine."""
    return family_for_codec_target()


@router.get("/compress/codecs")
def list_codecs():
    return get_available_codecs()


@router.get("/compress/resolutions")
def list_resolutions():
    return get_resolution_presets()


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
    copy_video = req.codec == COPY_VIDEO
    if copy_video and req.audio_mode == "copy" and not (req.combine_audio or req.repair_audio):
        raise HTTPException(422, "Nothing to do: video and audio are both set to copy")
    if copy_video:
        max_resolution = None
    audio = AudioOptions(
        req.audio_mode, req.audio_quality, req.audio_stereo, req.combine_audio, req.repair_audio
    )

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
                "max_resolution": None if copy_video else req.max_resolution,
                "audio_mode": req.audio_mode,
                "audio_quality": req.audio_quality,
                "audio_stereo": req.audio_stereo,
                "combine_audio": req.combine_audio,
                "repair_audio": req.repair_audio,
                "folders": sorted({os.path.dirname(p) for p in video_paths}),
            }
        )
        job = Job(
            type=JobType.COMPRESS,
            status=JobStatus.PENDING,
            library_id=library_id,
            settings=settings,
            total_files=len(video_paths),
        )
        held = [ClaimedFile(f.id, f.path, f.size or 0, f.codec_name) for f in files]
        job_id = commit_with_files(db, job, "video", held)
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
