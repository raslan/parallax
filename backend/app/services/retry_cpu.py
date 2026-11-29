"""GPU encode failures and the CPU retry that follows one.

A hardware encoder that fails on a file that has not been touched is a common, fixable
situation. Every job that can use one marks the failure with `GPU_FAILED_PREFIX`, leaves its
sources alone, and offers a retry on the software encoder for only the files that failed.

Splice owned these symbols first; they live here now so Compress, Toolbox and Splice share one
copy. `splice.py` re-exports them, so existing imports keep working.
"""

import json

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
