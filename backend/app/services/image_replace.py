"""Moving an image to Originals: on its own, or as a finished file takes its place (Upscale
replace, Image Compress).

The caller supplies the destination (`choose_dest`), so each feature keeps its own naming rule
while the back-up / overwrite / rollback mechanics live in one place.
"""

import contextlib
import logging
import os
from collections.abc import Callable

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.image import ImageFile
from app.models.original import Backup
from app.services import file_props, originals
from app.services.common import apply_lock, staged_beside
from app.services.image_scanner import forget_image_row
from app.services.live_photo import ClipInfo
from app.services.observatory_data import follow_rename

logger = logging.getLogger(__name__)


def set_aside_image(db: Session, f: ImageFile, clip: ClipInfo | None) -> None:
    """Back up an image with its clip (never a `shared` one) and drop it from the catalogue."""
    with apply_lock:  # the watcher must not prune the row between the move and the delete
        originals.back_up(db, "image", f.path, clip.path if clip else None)
        forget_image_row(db, f)
        db.commit()


def _record_result(db: Session, record: Backup, dest: str) -> None:
    """A failure only costs Restore the right to remove the new file."""
    try:
        originals.set_result(db, record, dest)
    except (OSError, SQLAlchemyError):
        db.rollback()
        logger.warning("Could not record the result %s", dest, exc_info=True)


def _swap(
    db: Session, src_path: str, staged: str, dest: str, keep_original: bool, clip_path: str | None
) -> Backup | None:
    """Move `staged` to `dest` and the original out of the way; undone if either step fails."""
    if dest == src_path:
        record = None
        if keep_original:
            record = originals.back_up(db, "image", src_path, clip_path)
        try:
            os.replace(staged, dest)
        except Exception:
            if record is not None:
                originals.put_back(db, record)
            raise
        return record
    os.replace(staged, dest)
    try:
        if keep_original:
            return originals.back_up(db, "image", src_path, clip_path)
        os.remove(src_path)
    except Exception:
        with contextlib.suppress(OSError):
            os.remove(dest)
        raise
    return None


def replace_original(
    image_id: int,
    src_path: str,
    tmp: str,
    choose_dest: Callable[[str], str],
    keep_original: bool,
    clip: ClipInfo | None = None,
) -> str:
    """Put the verified temp file in the original's place; the original is backed up to
    Originals (restorable) or, with `keep_original` off, is overwritten.

    `choose_dest(src_path)` picks the destination (the original's own path, or another name such
    as a HEIC/HEIF/AVIF's `<stem>.jpg`, never an existing file's name). Returns the path the
    result ended up at. The original's row is dropped; the watcher registers the new file.

    Holds the watcher's apply lock so its reconcile never sees the file and the row disagree. The
    name is also picked under it, so nothing else that takes the lock (the watcher, another
    replace) can claim it first; Organize and outside tools don't take it, and the window is tiny.
    If the swap fails the original is moved back and nothing changes.

    A Live Photo's `clip` follows its photo: backed up with it, or, with `keep_original` off,
    deleted once the swap succeeded (a failed delete is logged, never raised). A `shared` clip
    is never moved or deleted.
    """
    if clip is not None and clip.shared:
        clip = None
    with apply_lock:
        dest = choose_dest(src_path)
        db = SessionLocal()
        try:
            row = db.get(ImageFile, image_id)
            if row is None and keep_original:
                raise RuntimeError("the original is no longer in the library")
            file_props.copy_props(src_path, tmp)  # dates, permissions, xattrs of the original
            # In the destination's folder before the original is touched.
            with staged_beside(tmp, dest) as staged:
                record = _swap(
                    db, src_path, staged, dest, keep_original, clip.path if clip else None
                )
            if record is not None:
                _record_result(db, record, dest)
            if row is not None:
                forget_image_row(db, row)
            db.commit()
        finally:
            db.close()
        if clip is not None and not keep_original:
            try:
                if os.path.exists(clip.path):
                    os.remove(clip.path)
            except OSError:
                logger.warning("Could not delete the clip %s", clip.path, exc_info=True)
    if dest != src_path:
        follow_rename(src_path, dest)
    return dest
