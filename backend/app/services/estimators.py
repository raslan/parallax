"""Compression Estimators: two cheap numbers read from a video's own bitstream that sharpen the
Compress size estimate for short clips, where density alone cannot tell a starved source from a
near-static one.

- `qp_mean`: the mean quantizer of the first few hundred frames, read from the stream's headers
  without decoding (VP9 and AV1 `base_q_idx`, HEVC and H.264 slice QP).
- `packet_share`: the share of video packets above a small size (`PACKET_FLOOR` bytes per pixel),
  which marks near-static footage.

Both depend only on the source, so one measurement serves every target encoder, quality and
speed. A long file is sampled in three windows (`WINDOW_S` seconds at 20%, 50% and 80%), because
one stretch of a film is not the film. The values are stored on the `files` row with
`ESTIMATOR_VERSION`; a file whose bytes changed is measured again.
"""

import concurrent.futures as _cf
import logging
import re
import subprocess

from sqlalchemy.exc import SQLAlchemyError

from app.database import SessionLocal
from app.models.file import File
from app.models.job import Job, JobStatus
from app.services.common import arm_cancel, clear_cancel, fail_job, log, now, should_cancel
from app.services.scope import Scope, in_scope

logger = logging.getLogger(__name__)

ESTIMATOR_VERSION = 1
FRAMES = 300  # frames whose headers are read per window
PACKET_FLOOR = 0.0002  # bytes per pixel: a packet below it is a (nearly) unchanged frame
WINDOW_S = 30
LONG_FILE_S = 120  # a file at least this long is sampled in windows
WINDOWS = (0.2, 0.5, 0.8)
TIMEOUT_S = 120
WORKERS = 2

_TRACE = re.compile(r"\]\s+\d+\s+(\w+)\s+[01 ]*=\s*(-?\d+)\s*$")
_QP_FROM_INDEX = {"vp9", "av1"}  # `base_q_idx`
_QP_FROM_SLICES = {"h264": "pic_init_qp_minus26", "hevc": "init_qp_minus26"}


def _run(cmd: list[str]) -> str | None:
    try:
        result = subprocess.run(
            cmd, capture_output=True, text=True, timeout=TIMEOUT_S, check=False, errors="replace"
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return result.stdout if cmd[0] == "ffprobe" else result.stderr


def _windows(duration: float | None) -> list[float | None]:
    """Where to read: the start of each window, or `None` for the file's beginning."""
    if duration is None or duration < LONG_FILE_S:
        return [None]
    return [max(0.0, duration * share - WINDOW_S / 2) for share in WINDOWS]


def parse_qp(trace: str, codec: str) -> float | None:
    """The mean quantizer in ffmpeg's `trace_headers` output, or None when there is none."""
    values: list[float] = []
    init = 0
    wanted = _QP_FROM_SLICES.get(codec)
    for line in trace.splitlines():
        match = _TRACE.search(line)
        if match is None:
            continue
        name, raw = match[1], int(match[2])
        if codec in _QP_FROM_INDEX and name == "base_q_idx":
            values.append(float(raw))
        elif wanted is not None and name == wanted:
            init = raw
        elif wanted is not None and name == "slice_qp_delta":
            values.append(float(26 + init + raw))
    return sum(values) / len(values) if values else None


def _qp(path: str, codec: str, start: float | None) -> float | None:
    seek = ["-ss", f"{start:.2f}"] if start is not None else []
    trace = _run(
        ["ffmpeg", "-nostdin", "-v", "trace", *seek, "-i", path]
        + ["-map", "0:v:0", "-c:v", "copy", "-bsf:v", "trace_headers"]
        + ["-frames:v", str(FRAMES), "-f", "null", "-"]
    )
    return None if trace is None else parse_qp(trace, codec)


def parse_packet_share(sizes: str, width: int, height: int) -> float | None:
    """The share of packet sizes (one per line) that reach `PACKET_FLOOR` bytes per pixel."""
    packets = [
        int(part) for line in sizes.splitlines() if (part := line.strip().rstrip(",")).isdigit()
    ]
    if not packets or width <= 0 or height <= 0:
        return None
    floor = PACKET_FLOOR * width * height
    return sum(1 for size in packets if size >= floor) / len(packets)


def _packet_share(path: str, width: int, height: int, start: float | None) -> float | None:
    interval = ["-read_intervals", f"{start:.2f}%+{WINDOW_S}"] if start is not None else []
    sizes = _run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", *interval]
        + ["-show_entries", "packet=size", "-of", "csv=p=0", path]
    )
    return None if sizes is None else parse_packet_share(sizes, width, height)


def _mean(values: list[float | None]) -> float | None:
    found = [v for v in values if v is not None]
    return sum(found) / len(found) if found else None


def measure(
    path: str, codec: str | None, width: int | None, height: int | None, duration: float | None
) -> tuple[float | None, float | None]:
    """(mean quantizer, packet share) of a video, each None when it cannot be read. Blocking."""
    starts = _windows(duration)
    qp = _mean([_qp(path, codec, s) for s in starts]) if codec else None
    share = (
        _mean([_packet_share(path, width, height, s) for s in starts]) if width and height else None
    )
    return qp, share


def run_estimators_job(job_id: int, library_id: int, scope: Scope | None) -> None:
    """Measure every file of the library in `scope` that has no current measurement."""
    db = SessionLocal()
    job = None
    try:
        job = db.get(Job, job_id)
        if job is None:
            return
        job.status = JobStatus.RUNNING
        job.started_at = now()
        todo = [
            (f.id, f.path, f.codec_name, f.file_width, f.file_height, f.duration)
            for f in db.query(File).filter(File.library_id == library_id)
            if f.estimator_version != ESTIMATOR_VERSION and in_scope(f.path, scope)
        ]
        job.total_files = len(todo)
        db.commit()
        arm_cancel(job_id)
        done = 0
        cancelled = False
        with _cf.ThreadPoolExecutor(max_workers=WORKERS) as pool:
            futures = {pool.submit(measure, *row[1:]): row[0] for row in todo}
            for future in _cf.as_completed(futures):
                if should_cancel(job_id):
                    cancelled = True
                    for pending in futures:
                        pending.cancel()
                    break
                file_id = futures[future]
                try:
                    qp, share = future.result()
                except (OSError, ValueError):  # one unreadable file costs only itself
                    logger.exception("Estimators: could not measure file %s", file_id)
                    qp = share = None
                row = db.get(File, file_id)
                if row is not None:
                    row.qp_mean, row.packet_share = qp, share
                    row.estimator_version = ESTIMATOR_VERSION
                done += 1
                job.processed_files = done
                job.progress = min(99.0, done / max(1, len(todo)) * 100)
                db.commit()
        clear_cancel(job_id)
        job.status = JobStatus.CANCELLED if cancelled else JobStatus.COMPLETED
        job.finished_at = now()
        if not cancelled:
            job.progress = 100.0
        db.commit()
        log(db, job_id, f"Estimators {'cancelled' if cancelled else 'measured'}: {done} file(s)")
    except (OSError, ValueError, SQLAlchemyError) as exc:
        fail_job(db, job, exc)
    finally:
        db.close()
