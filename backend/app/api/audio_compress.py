import json
import os

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import SessionLocal, get_db
from app.models.audio_file import AudioFile
from app.models.job import Job, JobStatus, JobType
from app.queue import enqueue
from app.services.audio_compressor import (
    SAME_CODEC_HEADROOM,
    get_available_audio_codecs,
    run_audio_compress_job,
    split_by_target,
)
from app.services.job_files import ClaimedFile, commit_with_files

router = APIRouter()


class AudioCompressStartRequest(BaseModel):
    file_ids: list[int]
    codec: str = "opus"
    bitrate: int = 128
    keep_original: bool = True
    m4a: bool = False  # write Opus into an .m4a file instead of .opus


@router.get("/audio-compress/codecs")
def list_codecs():
    return get_available_audio_codecs()


@router.get("/audio-compress/above-target")
def above_target(library_id: int, codec: str, bitrate: int, db: Session = Depends(get_db)):
    """The files a compress job at this codec and bitrate (kbps) would re-encode, and the
    ones it would leave as they are."""
    file_ids, skip_ids = split_by_target(db, library_id, codec, bitrate)
    return {
        "file_ids": file_ids,
        "skip_ids": skip_ids,
        "same_codec_headroom_pct": round((SAME_CODEC_HEADROOM - 1) * 100),
    }


@router.post("/audio-compress/start")
async def start_audio_compress(req: AudioCompressStartRequest):
    if not req.file_ids:
        raise HTTPException(422, "No files specified")
    codec = next((c for c in get_available_audio_codecs() if c["id"] == req.codec), None)
    if codec is None:
        raise HTTPException(422, "Unknown audio codec")
    if not codec["bitrate_min"] <= req.bitrate <= codec["bitrate_max"]:
        raise HTTPException(
            422,
            f"{codec['label']} takes {codec['bitrate_min']} to {codec['bitrate_max']} kbps",
        )

    db = SessionLocal()
    try:
        files = db.query(AudioFile).filter(AudioFile.id.in_(req.file_ids)).all()
        if len(files) != len(req.file_ids):
            raise HTTPException(422, "One or more file IDs not found")

        audio_paths = [f.path for f in files]
        # Derive library_id from first file (all files should share one library)
        library_id = files[0].library_id if files else None

        settings = json.dumps(
            {
                "codec": req.codec,
                "bitrate": req.bitrate,
                "keep_original": req.keep_original,
                "m4a": req.m4a,
                "folders": sorted({os.path.dirname(p) for p in audio_paths}),
            }
        )
        job = Job(
            type=JobType.AUDIO_COMPRESS,
            status=JobStatus.PENDING,
            library_id=library_id,
            settings=settings,
            total_files=len(audio_paths),
        )
        held = [ClaimedFile(f.id, f.path, f.size or 0, f.codec_name) for f in files]
        job_id = commit_with_files(db, job, "audio", held)
    finally:
        db.close()

    await enqueue(
        job_id,
        run_audio_compress_job,
        job_id,
        audio_paths,
        req.codec,
        req.bitrate,
        req.keep_original,
        req.m4a,
    )

    return {"job_id": job_id}
