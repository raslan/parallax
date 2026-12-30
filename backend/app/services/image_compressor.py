"""Image Compress job runner: the queue job body for the Image Compress page.

Per file: encode to a temp sibling, verify it, then hand it to `image_replace.replace_original`
(back up or overwrite the original, Live Photo clip following its photo). Never holds a DB
session across encoding or file IO.
"""

import contextlib
import json
import logging
import os
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

from PIL import Image
from sqlalchemy.exc import SQLAlchemyError

from app.database import SessionLocal
from app.models.image import ImageFile
from app.models.job import Job, JobStatus
from app.models.settings import get_setting
from app.services import (
    fs_watcher,
    image_compress_io,
    image_compress_plan,
    image_replace,
    job_files,
    live_photo,
    stats,
)
from app.services.common import (
    arm_cancel,
    clear_cancel,
    fail_job,
    failure_message,
    log,
    now,
    should_cancel,
    temp_sibling_path,
    unwritable_folder,
)
from app.services.live_photo import ClipInfo
from app.services.upscale_image_io import UnsupportedImage

logger = logging.getLogger(__name__)


@dataclass
class _Source:
    id: int
    path: str
    library_id: int


def _set_job(job_id: int, **fields) -> None:
    db = SessionLocal()
    try:
        job = db.get(Job, job_id)
        if job is not None:
            for k, v in fields.items():
                setattr(job, k, v)
            db.commit()
    finally:
        db.close()


_NAME_TAKEN = "a file with that name already exists"


class _NameTaken(RuntimeError):
    """A Live Photo's result would need a renamed stem; the swap is refused untouched."""


def _progress(job_id: int, **fields) -> None:
    """A progress write must never lose the batch record: log and carry on."""
    try:
        _set_job(job_id, **fields)
    except Exception:
        logger.warning("could not write progress for job %s", job_id, exc_info=True)


def _same_stem(a: str, b: str) -> bool:
    return os.path.splitext(a)[0] == os.path.splitext(b)[0]


def _compress_if_writable(src: _Source, *args) -> dict:
    if reason := unwritable_folder(src.path):
        name = os.path.basename(src.path)
        blank = {"output": None, "skipped": None, "clip": None}
        return {"id": src.id, "name": name, "error": reason, **blank}
    return _compress_one(src, *args)


def _compress_one(
    src: _Source,
    clip: ClipInfo | None,
    job_id: int,
    fmt: str,
    quality: int,
    max_resolution: int | None,
    strip_metadata: bool,
    keep_original: bool,
    live_photos: str,
) -> dict:
    result = {
        "id": src.id,
        "name": os.path.basename(src.path),
        "output": None,
        "skipped": None,
        "error": None,
        "clip": None,
    }
    if not os.path.isfile(src.path):
        result["skipped"] = "source file no longer exists"
        return result
    reason = image_compress_plan.skip_reason(src.path)
    if reason:
        result["skipped"] = reason
        return result
    if clip is not None:
        if live_photos == "skip":
            result["skipped"] = "Live Photo skipped"
            return result
        if live_photos == "keep_clip" and not image_compress_plan.live_keep_clip_allowed(
            src.path, fmt, strip_metadata
        ):
            result["skipped"] = "a Live Photo keeps its clip only as a JPEG with metadata kept"
            return result
        if not _same_stem(image_compress_plan.result_path(src.path, fmt), src.path):
            # A renamed stem would cut the photo off from its clip.
            result["skipped"] = _NAME_TAKEN
            return result

    ext = image_compress_plan.output_extension(src.path, fmt)
    tmp = temp_sibling_path(src.path, ext, "compressing")
    try:
        size_in = os.path.getsize(src.path)
        dims = image_compress_io.encode_image(
            src.path, tmp, fmt, quality, max_resolution, strip_metadata
        )
        size_out = os.path.getsize(tmp)
        if size_out <= 0:
            raise RuntimeError("the written file is empty")
        with Image.open(tmp) as check:  # the written file must be the size the encoder reported
            if check.size != tuple(dims):
                raise RuntimeError("written file has the wrong dimensions")
        move_clip = clip if live_photos == "remove_motion" else None
        paired = clip is not None  # keep_clip / remove_motion: the stem must not change

        def choose_dest(p: str) -> str:
            # Runs under the apply lock, so the name cannot change after this check.
            dest = image_compress_plan.result_path(p, fmt)
            if paired and not _same_stem(dest, p):
                raise _NameTaken(_NAME_TAKEN)
            return dest

        final = image_replace.replace_original(
            src.id, src.path, tmp, choose_dest, keep_original, move_clip
        )
        result["output"] = final
        if move_clip is not None:
            if move_clip.shared:
                result["clip"] = "shared clip kept"
            elif keep_original:
                result["clip"] = "backed up"
            else:  # the helper only logs a failed delete, so look at the disk
                result["clip"] = "delete failed" if os.path.exists(move_clip.path) else "deleted"
        # A clip that really left the library is refunded on restore, so count it going out.
        clip_left = move_clip is not None and result.get("clip") in ("backed up", "deleted")
        with contextlib.suppress(Exception):
            stats.note_bytes(job_id, size_in + (move_clip.size if clip_left else 0), size_out, 0)
    except (UnsupportedImage, _NameTaken) as exc:
        result["skipped"] = str(exc)
    except Exception as exc:
        logger.warning("compress of %s failed", src.path, exc_info=True)
        result["error"] = f"{type(exc).__name__}: {exc}"[:300]
    finally:
        with contextlib.suppress(OSError):
            os.remove(tmp)
    return result


def _log(job_id: int, message: str, level: str = "info") -> None:
    """One line on the Jobs page; like progress, a failed write never stops the batch."""
    try:
        db = SessionLocal()
        try:
            log(db, job_id, message, level)
        finally:
            db.close()
    except SQLAlchemyError:
        logger.warning("could not write a log line for job %s", job_id, exc_info=True)


def _log_outcome(job_id: int, name: str, result: dict) -> None:
    if result["error"]:
        _log(job_id, f"Failed: {name} — {result['error']}", "error")
    elif result["skipped"]:
        _log(job_id, f"Skipped: {name} — {result['skipped']}", "warning")
    else:
        _log(job_id, f"Done: {name}")


class _Batch:
    """Runs the files on up to `workers` threads; results keep the order of `file_ids`."""

    def __init__(
        self,
        job_id: int,
        rows: dict[int, _Source],
        total: int,
        compress: Callable[[_Source], dict],
    ) -> None:
        self.job_id = job_id
        self.rows = rows
        self.total = total
        self.compress = compress
        self.lock = threading.Lock()
        self.running: dict[int, str] = {}
        self.done = 0
        self.failures: list[tuple[str, str]] = []

    def run(self, file_ids: list[int], workers: int) -> list[dict]:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            return [r for r in pool.map(self._one, file_ids) if r is not None]

    def _one(self, fid: int) -> dict | None:
        """None when the job was cancelled before this file started."""
        if should_cancel(self.job_id):
            return None
        s = self.rows.get(fid)
        name = os.path.basename(s.path) if s else f"file {fid}"
        if s is None:
            result = {
                "id": fid,
                "output": None,
                "skipped": "image no longer in the library",
                "error": None,
                "clip": None,
            }
        else:
            with self.lock:
                self.running[fid] = name
                _progress(self.job_id, current_file=" · ".join(self.running.values()))
            _log(self.job_id, f"Compressing: {name}")
            job_files.set_progress(self.job_id, s.path, 0)
            result = self.compress(s)
            job_files.finish_image(self.job_id, s.path, result)
        _log_outcome(self.job_id, name, result)
        with self.lock:
            self.running.pop(fid, None)
            self.done += 1
            fields = {
                "processed_files": self.done,
                "progress": min(self.done / self.total * 100.0, 99.0),
            }
            if result["error"]:
                self.failures.append((name, result["error"]))
                fields["error"] = failure_message(self.failures)[:512]
            _progress(self.job_id, **fields)
        return result


def run_image_compress_job(
    job_id: int,
    file_ids: list[int],
    fmt: str,
    quality: int,
    max_resolution: int | None,
    strip_metadata: bool,
    keep_original: bool,
    live_photos: str,
) -> None:
    try:
        db = SessionLocal()
        try:
            job = db.get(Job, job_id)
            if job is None:
                return
            job.status = JobStatus.RUNNING
            job.started_at = now()
            rows = {
                r.id: _Source(r.id, r.path, r.library_id)
                for r in db.query(ImageFile).filter(ImageFile.id.in_(file_ids)).all()
            }
            sources = [rows[i] for i in file_ids if i in rows]
            job.total_files = len(file_ids)  # an id whose row is gone still gets a result entry
            existing = json.loads(job.settings) if job.settings else {}
            workers = max(1, int(get_setting(db, "max_concurrent_image_compress", "1")))
            db.commit()
        finally:
            db.close()

        # One exiftool pass for the whole job, with no DB session held (it never raises).
        runnable = [s.path for s in sources]
        clips = live_photo.find_clips(runnable) if runnable else {}

        def compress(s: _Source) -> dict:
            return _compress_if_writable(
                s,
                clips.get(s.path),
                job_id,
                fmt,
                quality,
                max_resolution,
                strip_metadata,
                keep_original,
                live_photos,
            )

        arm_cancel(job_id)
        try:
            results = _Batch(job_id, rows, len(file_ids), compress).run(file_ids, workers)
        finally:
            clear_cancel(job_id)
        cancelled = len(results) < len(file_ids)

        ok = [r for r in results if r["output"]]
        if ok:
            # Best-effort, once per batch: makes the new files appear now, not after the debounce.
            with contextlib.suppress(Exception):
                fs_watcher._apply(
                    "image", sources[0].library_id, frozenset(r["output"] for r in ok)
                )
        failed = [r for r in results if r["error"]]
        if cancelled:
            status = JobStatus.CANCELLED
        elif failed and not ok:
            status = JobStatus.FAILED
        else:
            status = JobStatus.COMPLETED
        existing["results"] = results
        fields = dict(
            status=status,
            finished_at=now(),
            current_file=None,
            processed_files=len(results),
            settings=json.dumps(existing),
        )
        if status != JobStatus.CANCELLED:
            fields["progress"] = 100.0
        bad = [r for r in results if not r["output"]]
        # A skip is a deliberate outcome, kept in `results` for the page to word; only a file that
        # went wrong makes the job's `error`.
        if failed:
            fields["error"] = failure_message([(r["name"], r["error"]) for r in failed])[:512]
        _set_job(job_id, **fields)
        verdict = "cancelled" if cancelled else "complete"
        _log(job_id, f"Compress {verdict} — {len(ok)} succeeded, {len(bad)} not compressed")
    except Exception as exc:
        logger.exception("image compress job %s crashed", job_id)
        clear_cancel(job_id)
        db = SessionLocal()
        try:
            fail_job(db, db.get(Job, job_id), exc)
        finally:
            db.close()
