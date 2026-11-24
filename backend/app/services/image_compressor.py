"""Image Compress job runner: the queue job body for the Image Compress page.

Per file: encode to a temp sibling, verify it, then hand it to `image_replace.replace_original`
(quarantine or overwrite the original, Live Photo clip following its photo). Never holds a DB
session across encoding or file IO.
"""

import contextlib
import json
import logging
import os
from dataclasses import dataclass

from PIL import Image

from app.database import SessionLocal
from app.models.image import ImageFile, ImageStatus
from app.models.job import Job, JobStatus
from app.services import (
    fs_watcher,
    image_compress_io,
    image_compress_plan,
    image_replace,
    live_photo,
    stats,
)
from app.services.common import (
    arm_cancel,
    clear_cancel,
    fail_job,
    now,
    should_cancel,
    temp_sibling_path,
)
from app.services.live_photo import ClipInfo
from app.services.upscale_image_io import UnsupportedImage

logger = logging.getLogger(__name__)


@dataclass
class _Source:
    id: int
    path: str
    library_id: int
    status: str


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
    result = {"id": src.id, "output": None, "skipped": None, "error": None, "clip": None}
    if src.status == ImageStatus.QUARANTINED:
        result["skipped"] = "image is quarantined"
        return result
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
                result["clip"] = "quarantined"
            else:  # the helper only logs a failed delete, so look at the disk
                result["clip"] = "delete failed" if os.path.exists(move_clip.path) else "deleted"
        # A clip that really left the library is refunded on restore, so count it going out.
        clip_left = move_clip is not None and result.get("clip") in ("quarantined", "deleted")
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
                r.id: _Source(r.id, r.path, r.library_id, r.status)
                for r in db.query(ImageFile).filter(ImageFile.id.in_(file_ids)).all()
            }
            sources = [rows[i] for i in file_ids if i in rows]
            job.total_files = len(file_ids)  # an id whose row is gone still gets a result entry
            existing = json.loads(job.settings) if job.settings else {}
            db.commit()
        finally:
            db.close()

        # One exiftool pass for the whole job, with no DB session held (it never raises).
        runnable = [s.path for s in sources if s.status != ImageStatus.QUARANTINED]
        clips = live_photo.find_clips(runnable) if runnable else {}

        arm_cancel(job_id)
        results: list[dict] = []
        cancelled = False
        try:
            for fid in file_ids:
                if should_cancel(job_id):
                    cancelled = True
                    break
                s = rows.get(fid)
                if s is None:
                    results.append(
                        {
                            "id": fid,
                            "output": None,
                            "skipped": "image no longer in the library",
                            "error": None,
                            "clip": None,
                        }
                    )
                else:
                    _progress(job_id, current_file=os.path.basename(s.path))
                    results.append(
                        _compress_one(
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
                    )
                _progress(
                    job_id,
                    processed_files=len(results),
                    progress=min(len(results) / len(file_ids) * 100.0, 99.0),
                )
        finally:
            clear_cancel(job_id)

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
        if bad and not cancelled:
            reasons = "; ".join((r["error"] or r["skipped"] or "failed") for r in bad[:3])
            fields["error"] = f"{len(bad)} file(s) not compressed: {reasons}"[:512]
        _set_job(job_id, **fields)
    except Exception as exc:
        logger.exception("image compress job %s crashed", job_id)
        clear_cancel(job_id)
        db = SessionLocal()
        try:
            fail_job(db, db.get(Job, job_id), exc)
        finally:
            db.close()
