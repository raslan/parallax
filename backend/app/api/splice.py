import json
import os
import shutil
from dataclasses import dataclass
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app.database import SessionLocal
from app.models.file import File
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.queue import enqueue
from app.services import splice as sp
from app.services import splice_probe
from app.services.common import is_ignored_dir
from app.services.job_files import ClaimedFile, commit_with_files
from app.services.splice_subtitles import plan_subtitles

router = APIRouter()


Codec = Literal["h264", "hevc", "av1"]
Speed = Literal["slow", "medium", "fast"]


class SpliceReencode(BaseModel):
    codec: Codec = "h264"
    crf: int = Field(23, ge=0, le=63)
    speed: Speed = "medium"
    reference_file_id: int | None = None
    force_cpu: bool = False  # skip any hardware encoder (GPU unusable on this host)


class SplicePreflightRequest(BaseModel):
    file_ids: list[int]
    reference_file_id: int | None = None
    output_name: str | None = None
    output_dir: str | None = None
    codec: Codec = "h264"
    # file id -> which audio track to merge, counting from 0; unlisted files use their default
    audio_tracks: dict[int, int] = Field(default_factory=dict)
    subtitles: bool = False  # join the files' text subtitles into the merged video


class SpliceMergeRequest(BaseModel):
    file_ids: list[int]
    output_name: str
    output_dir: str | None = None
    chapters: bool = True
    reencode: SpliceReencode | None = None
    audio_tracks: dict[int, int] = Field(default_factory=dict)
    subtitles: bool = False


@dataclass(frozen=True)
class _Source:
    """The few `File` columns the routes need, copied out so the DB session can be
    closed before any ffprobe runs (a pooled connection must never be held across a
    subprocess — see CODE_CONVENTIONS backend B4)."""

    id: int
    path: str
    filename: str
    size: int
    codec: str | None
    library_id: int
    library_path: str


def _load_ordered(file_ids: list[int]) -> list[_Source]:
    if len(file_ids) < 2:
        raise HTTPException(422, "Pick at least two files")
    if len(set(file_ids)) != len(file_ids):
        raise HTTPException(422, "Duplicate files in selection")
    db = SessionLocal()
    try:
        rows = {
            f.id: _Source(f.id, f.path, f.filename, f.size or 0, f.codec_name, f.library_id, root)
            for f, root in db.query(File, Library.path)
            .join(Library, Library.id == File.library_id)
            .filter(File.id.in_(file_ids))
            .all()
        }
    finally:
        db.close()
    if len(rows) != len(file_ids):
        raise HTTPException(422, "One or more file IDs not found")
    ordered = [rows[i] for i in file_ids]
    if len({f.library_id for f in ordered}) != 1:
        raise HTTPException(422, "All files must be in the same library")
    return ordered


def _clean_name(name: str) -> str:
    try:
        return sp.validate_output_name(name)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


def _output_dir(files: list[_Source], requested: str | None) -> tuple[str, str]:
    """`(folder the merge writes into, the library's real root)`. The folder is spelled under
    the library's own path, because `File.path` rows are."""
    library_path = files[0].library_path
    root = os.path.realpath(library_path)
    if requested is None:
        return os.path.commonpath([os.path.dirname(f.path) for f in files]), root
    try:
        real = os.path.realpath(requested)
        exists = os.path.isdir(real)
    except ValueError as e:
        raise HTTPException(422, "Output folder is not a valid path") from e
    if not exists:
        raise HTTPException(422, "Output folder does not exist")
    if os.path.commonpath([root, real]) != root:
        raise HTTPException(422, "Output folder must be inside the library")
    parts = [] if real == root else os.path.relpath(real, root).split(os.sep)
    if any(is_ignored_dir(part) for part in parts):
        raise HTTPException(422, "Output folder is one the library does not scan")
    return (os.path.join(library_path, *parts) if parts else library_path), root


def _target(files: list[_Source], out_dir: str, stem: str, ext: str) -> tuple[str, bool]:
    target = os.path.join(out_dir, stem + ext)
    sources = {f.path for f in files}
    return target, (os.path.exists(target) and target not in sources)


def _facts_for(files: list[_Source], picks: dict[int, int]) -> list[splice_probe.StreamFacts]:
    try:
        return [splice_probe.probe_facts(f.path, picks.get(f.id)) for f in files]
    except splice_probe.ProbeError as e:
        raise HTTPException(422, str(e)) from e


def _reference_index(files: list[_Source], reference_file_id: int | None) -> int:
    ref_id = reference_file_id or files[0].id
    idx = next((i for i, f in enumerate(files) if f.id == ref_id), None)
    if idx is None:
        raise HTTPException(422, "reference_file_id is not in the selection")
    return idx


@router.post("/splice/preflight")
def preflight(req: SplicePreflightRequest):
    files = _load_ordered(req.file_ids)
    ref_idx = _reference_index(files, req.reference_file_id)
    out_dir, library_root = _output_dir(files, req.output_dir)
    facts = _facts_for(files, req.audio_tracks)
    ref = facts[ref_idx]
    verdict = sp.verdict_for(ref, facts)
    ext = sp.pick_output_ext(
        verdict, os.path.splitext(files[0].path)[1], req.codec if verdict == "reencode" else None
    )
    conflict = False
    if req.output_name is not None:
        _, conflict = _target(files, out_dir, _clean_name(req.output_name), ext)
    return {
        "verdict": verdict,
        "reference_file_id": files[ref_idx].id,
        "output_ext": ext,
        "output_dir": out_dir,
        "library_root": library_root,
        "name_conflict": conflict,
        "free_bytes": shutil.disk_usage(out_dir).free,
        "total_duration": sum(f.duration for f in facts),
        "total_size": sum(f.size for f in files),
        "subtitle_notes": (
            list(plan_subtitles([f.subtitles for f in facts], ext).notes) if req.subtitles else []
        ),
        "files": [
            {
                "file_id": f.id,
                "filename": f.filename,
                "size": f.size,
                "duration": fa.duration,
                "width": fa.width,
                "height": fa.height,
                "fps": fa.fps,
                "vcodec": fa.vcodec,
                "acodec": fa.acodec,
                "audio_tracks": list(fa.audio_tracks),
                "audio_track": fa.audio_ordinal,
                "reasons": [] if i == ref_idx else sp.mismatch_reasons(ref, fa),
            }
            for i, (f, fa) in enumerate(zip(files, facts, strict=True))
        ],
    }


def _create_job(files: list[_Source], settings: dict) -> int:
    db = SessionLocal()
    try:
        job = Job(
            type=JobType.SPLICE_MERGE,
            status=JobStatus.PENDING,
            library_id=files[0].library_id,
            settings=json.dumps(settings),
            total_files=1,
        )
        held = [ClaimedFile(f.id, f.path, f.size, f.codec) for f in files]
        return commit_with_files(db, job, "video", held)
    finally:
        db.close()


@router.post("/splice/merge")
async def start_merge(req: SpliceMergeRequest):
    stem = _clean_name(req.output_name)
    files = _load_ordered(req.file_ids)
    ref_idx = _reference_index(files, req.reencode.reference_file_id if req.reencode else None)
    out_dir, _ = await run_in_threadpool(_output_dir, files, req.output_dir)
    # ffprobe is blocking subprocess work — keep it off the event loop
    facts = await run_in_threadpool(_facts_for, files, req.audio_tracks)
    verdict = sp.verdict_for(facts[ref_idx], facts)
    if verdict == "reencode" and req.reencode is None:
        raise HTTPException(
            422, "Files are not stream-copy compatible; re-encode settings required"
        )
    codec = req.reencode.codec if (req.reencode and verdict == "reencode") else None
    ext = sp.pick_output_ext(verdict, os.path.splitext(files[0].path)[1], codec)
    _, conflict = await run_in_threadpool(_target, files, out_dir, stem, ext)
    if conflict:
        raise HTTPException(409, f"{stem}{ext} already exists in the output folder")

    settings = {
        "file_ids": req.file_ids,
        "output_name": stem,
        "output_dir": out_dir,
        "chapters": req.chapters,
        "verdict": verdict,
        "reencode": (
            req.reencode.model_dump(exclude={"force_cpu"})
            if (req.reencode and verdict == "reencode")
            else None
        ),
        "reference_index": ref_idx,
        "force_cpu": bool(req.reencode and req.reencode.force_cpu),
        "subtitles": req.subtitles,
        "audio_tracks": {
            str(f.id): fa.audio_ordinal
            for f, fa in zip(files, facts, strict=True)
            if fa.audio_ordinal is not None
        },
    }
    job_id = _create_job(files, settings)
    await enqueue(
        job_id, sp.run_splice_job, job_id, req.file_ids, [f.path for f in files], settings
    )
    return {"job_id": job_id}
