"""The swap that puts a finished image in an original's place (Upscale replace, Image Compress).

The caller supplies the destination (`choose_dest`), so each feature keeps its own naming rule
while the quarantine / overwrite / rollback mechanics live in one place.
"""

import contextlib
import logging
import os
import shutil
from collections.abc import Callable

from app.database import SessionLocal
from app.models.image import ImageFile
from app.services import file_props
from app.services.common import apply_lock, staged_beside
from app.services.image_quarantine import (
    file_sha256,
    forget_image_row,
    move_to_quarantine,
    record_result,
)
from app.services.live_photo import ClipInfo

logger = logging.getLogger(__name__)


def replace_original(
    image_id: int,
    src_path: str,
    tmp: str,
    choose_dest: Callable[[str], str],
    keep_original: bool,
    clip: ClipInfo | None = None,
) -> str:
    """Put the verified temp file in the original's place; the original goes to `_quarantine/`
    (restorable, like the video `_originals/`) or, with `keep_original` off, is overwritten.

    `choose_dest(src_path)` picks the destination (the original's own path, or another name such
    as a HEIC/HEIF/AVIF's `<stem>.jpg`, never an existing file's name): the new file is moved in
    first, then the original is quarantined or deleted. Returns the path the result ended up at.

    Holds the watcher's apply lock so its reconcile never sees the file and the row disagree. The
    name is also picked under it, so nothing else that takes the lock (the watcher, another
    replace) can claim it first; Organize and outside tools don't take it, and the window is tiny.
    If the swap fails the original is moved back and nothing is committed.

    A Live Photo's `clip` follows its photo: quarantined with it, or, with `keep_original` off,
    deleted once the commit succeeded (a failed delete is logged, never raised). A `shared` clip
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
            # The exact bytes about to go in place, so Restore can later delete this file and
            # nothing else; hashed before the move so a failed swap leaves nothing recorded.
            link = (os.path.getsize(tmp), file_sha256(tmp)) if keep_original else None
            # In the destination's folder before the original is touched.
            with staged_beside(tmp, dest) as staged:
                if dest == src_path:
                    quarantined_to = move_to_quarantine(row, clip) if keep_original else None
                    try:
                        os.replace(staged, dest)
                    except Exception:
                        db.rollback()
                        if quarantined_to:
                            shutil.move(quarantined_to, src_path)
                            if clip is not None:  # the clip sits beside the photo, under its stem
                                stem = os.path.splitext(quarantined_to)[0]
                                try:
                                    shutil.move(stem + os.path.splitext(clip.path)[1], clip.path)
                                except OSError:
                                    logger.warning(
                                        "Could not put the clip %s back", clip.path, exc_info=True
                                    )
                        raise
                else:
                    os.replace(staged, dest)
                    try:
                        if keep_original:
                            move_to_quarantine(row, clip)
                        else:
                            os.remove(src_path)
                    except Exception:
                        db.rollback()
                        with contextlib.suppress(OSError):
                            os.remove(dest)
                        raise
            if link is not None and row is not None:
                record_result(row, dest, *link)  # overwrites a link from an earlier swap
            if not keep_original and row is not None:
                forget_image_row(db, row)  # the watcher registers the new file under this path
            db.commit()
        finally:
            db.close()
        if clip is not None and not keep_original:
            try:
                if os.path.exists(clip.path):
                    os.remove(clip.path)
            except OSError:
                logger.warning("Could not delete the clip %s", clip.path, exc_info=True)
    return dest
