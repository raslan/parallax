"""GPU encode failures and the CPU retry that follows one.

A hardware encoder that fails on a file that has not been touched is a common, fixable
situation. Every job that can use one marks the failure with `GPU_FAILED_PREFIX`, leaves its
sources alone, and offers a retry on the software encoder for only the files that failed.

Splice owned these symbols first; they live here now so Compress, Toolbox and Splice share one
copy. `splice.py` re-exports them, so existing imports keep working.
"""

import json
import os
from collections.abc import Callable

from fastapi import HTTPException

from app.models.file import File
from app.models.job import Job, JobStatus, JobType

GPU_FAILED_PREFIX = "GPU encode failed"  # job.error marker the UI/retry route key off

_SOFTWARE_ENCODERS = {"h264": "libx264", "hevc": "libx265", "av1": "libsvtav1"}


def software_encoder(codec: str) -> str:
    """The CPU encoder for a target codec. An unknown codec never yields a hardware one."""
    return _SOFTWARE_ENCODERS.get(codec, "libx264")


class GpuEncodeFailed(RuntimeError):
    """A hardware-encoder ffmpeg run failed; the caller may offer a CPU retry."""


def gpu_failure_message(err: str | None) -> str:
    """The error text a GPU encode failure must carry, for the UI and the retry route."""
    return f"{GPU_FAILED_PREFIX}: {err or 'encoder failed'}"


def mark_gpu_failed(settings: dict | None, paths: list[str]) -> dict:
    """A copy of `settings` recording the source paths that GPU-failed.

    The key is removed when nothing failed, so an absent entry means "no GPU failure" and a
    completed job never carries a stale list. Sorted and de-duplicated so two runs of the same
    files record the same thing.
    """
    out = dict(settings or {})
    failed = sorted(set(paths))
    if failed:
        out["gpu_failed"] = failed
    else:
        out.pop("gpu_failed", None)
    return out


def gpu_failed_paths(settings: str | dict | None) -> list[str]:
    """The source paths a job recorded as GPU-failed. Never raises on a junk settings blob."""
    if isinstance(settings, str):
        try:
            settings = json.loads(settings) if settings else {}
        except (ValueError, TypeError):
            return []
    if not isinstance(settings, dict):
        return []
    paths = settings.get("gpu_failed")
    if not isinstance(paths, list):
        return []
    return [p for p in paths if isinstance(p, str) and p]


# --- retrying ---------------------------------------------------------------

RETRYABLE_TYPES: tuple[str, ...] = (
    JobType.COMPRESS,
    JobType.TOOLBOX_FIX,
    JobType.SPLICE_MERGE,
)


def retryable(job: Job) -> bool:
    """A job can offer Retry with CPU when it is a retryable type that recorded at least one
    GPU-failed file, or a failed Splice merge whose error carries the marker."""
    if job.type not in RETRYABLE_TYPES:
        return False
    if gpu_failed_paths(job.settings):
        return True
    return job.status == JobStatus.FAILED and (job.error or "").startswith(GPU_FAILED_PREFIX)


def _settings(job: Job) -> dict:
    try:
        parsed = json.loads(job.settings or "{}")
    except (ValueError, TypeError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _as_int(value) -> int | None:
    """A job id that may have been persisted as a JSON number or a numeric string."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def _valid_paths(s: dict) -> bool:
    """Whether a Compress job's settings can be rebuilt into a runnable job."""
    from app.services.compressor import AUDIO_MODES, AUDIO_QUALITY_KBPS, RESOLUTION_PRESETS

    preset = s.get("max_resolution")
    if preset is not None and preset not in RESOLUTION_PRESETS:
        return False
    if s.get("audio_mode", "auto") not in AUDIO_MODES:
        return False
    if s.get("audio_quality", "medium") not in AUDIO_QUALITY_KBPS:
        return False
    if not isinstance(s.get("audio_stereo", False), bool):
        return False
    try:
        int(s.get("crf", 28))
    except (TypeError, ValueError):
        return False
    return isinstance(s.get("codec", "hevc"), str) and isinstance(s.get("speed", "medium"), str)


def restart_job(job: Job, new_job_id: int, paths: list[str]) -> tuple[Callable, tuple]:
    """The runner and positional arguments that re-run `job` on the software encoder."""
    from app.services.compressor import RESOLUTION_PRESETS, AudioOptions, run_compress_job
    from app.services.splice import run_splice_job
    from app.services.toolbox import run_toolbox_job

    s = _settings(job)
    if job.type == JobType.COMPRESS:
        preset = s.get("max_resolution")
        audio = AudioOptions(
            s.get("audio_mode", "auto"),
            s.get("audio_quality", "medium"),
            s.get("audio_stereo", False),
        )
        return run_compress_job, (
            new_job_id,
            paths,
            s.get("codec", "hevc"),
            s.get("crf", 28),
            s.get("speed", "medium"),
            s.get("keep_original", True),
            RESOLUTION_PRESETS.get(preset) if preset else None,
            audio,
        )
    if job.type == JobType.TOOLBOX_FIX:
        settings = {k: v for k, v in s.items() if k not in ("gpu_failed", "force_cpu", "retry_of")}
        return run_toolbox_job, (new_job_id, paths, settings, s.get("keep_original", True))
    settings = {**s, "force_cpu": True}
    settings.pop("gpu_failed", None)
    return run_splice_job, (new_job_id, s.get("file_ids", []), paths, settings)


def plan_retry(db, job_id: int) -> tuple[int, Callable, tuple]:
    """Everything `POST /jobs/{job_id}/retry-cpu` decides, minus the enqueue.

    Returns `(new_job_id, runner, args)`. Raises HTTPException for every refusal.
    """
    old = db.get(Job, job_id)
    if old is None:
        raise HTTPException(404, "Job not found")
    if not retryable(old):
        raise HTTPException(409, "Only a job that failed on the GPU can be retried on CPU")

    if old.type == JobType.SPLICE_MERGE:
        file_ids = _settings(old).get("file_ids") or []
        rows = [db.get(File, fid) for fid in file_ids]
        if not file_ids or any(r is None or not os.path.exists(r.path) for r in rows):
            raise HTTPException(409, "A source file is no longer available")
        paths = [r.path for r in rows]
    else:
        paths = gpu_failed_paths(old.settings)
        if not paths:
            raise HTTPException(409, "Only a job that failed on the GPU can be retried on CPU")
        for p in paths:
            row = db.query(File).filter(File.path == p).first()
            if row is None or not os.path.exists(p):
                raise HTTPException(409, "A file to retry is no longer available")

    active = (
        db.query(Job)
        .filter(
            Job.type == old.type,
            Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING]),
        )
        .all()
    )
    for j in active:
        if _as_int(_settings(j).get("retry_of")) == old.id:
            raise HTTPException(409, "A CPU retry of this job is already queued or running")

    s = _settings(old)
    # Validate before committing: a structurally corrupt settings blob must be a 409, never a
    # traceback after the new PENDING row already exists (that would leave an orphan job).
    if old.type == JobType.COMPRESS and not _valid_paths(s):
        raise HTTPException(409, "This job's settings can no longer be read")
    try:
        args = restart_job(old, -1, paths)[1]
    except (TypeError, ValueError, KeyError, AttributeError):
        raise HTTPException(409, "This job's settings can no longer be read") from None

    new = Job(
        type=old.type,
        status=JobStatus.PENDING,
        library_id=old.library_id,
        settings=json.dumps({**s, "force_cpu": True, "retry_of": old.id}),
        total_files=len(paths),
    )
    db.add(new)
    db.commit()
    db.refresh(new)
    new_id = new.id
    fn, args = restart_job(old, new_id, paths)
    return new_id, fn, args
