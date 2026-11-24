"""Shared image quarantine/forget mechanics.

Used by the Images API (quarantine / delete) and by image Upscale's "replace originals", so the
file move and the row bookkeeping live in one place. Callers own the DB commit and any stats.
"""

import logging
import os
import shutil

from sqlalchemy.orm import Session

from app.models.image import ImageDetection, ImageFile, ImageStatus
from app.services import image_scanner
from app.services.live_photo import ClipInfo

logger = logging.getLogger(__name__)


def _free_name(directory: str, filename: str, image_id: int) -> str:
    """`filename`, or `<stem>_<id>[_<n>]<ext>` when something already sits at that name."""
    stem, ext = os.path.splitext(filename)
    candidate, n = filename, 0
    while os.path.exists(os.path.join(directory, candidate)):
        candidate = f"{stem}_{image_id}{'' if n == 0 else f'_{n}'}{ext}"
        n += 1
    return candidate


class RestoreConflict(Exception):
    """A file already sits at a destination Restore would write to; `name` is that file's name."""

    def __init__(self, name: str):
        super().__init__(name)
        self.name = name


def _free_stem(directory: str, stem: str, exts: tuple[str, ...], image_id: int) -> str:
    """`stem`, or `<stem>_<id>[_<n>]`, such that `stem + ext` is free for every ext."""
    candidate, n = stem, 0
    while any(os.path.exists(os.path.join(directory, candidate + e)) for e in exts):
        candidate = f"{stem}_{image_id}{'' if n == 0 else f'_{n}'}"
        n += 1
    return candidate


def _move_pair(
    photo_src: str, photo_dest: str, clip_src: str | None, clip_dest: str | None
) -> None:
    """Move the photo, then its clip; if the clip move fails put the photo back and re-raise.

    A failing put-back is logged and never replaces the original error.
    """
    shutil.move(photo_src, photo_dest)
    if clip_src is None or clip_dest is None:
        return
    try:
        shutil.move(clip_src, clip_dest)
    except Exception:
        try:
            shutil.move(photo_dest, photo_src)
        except Exception:
            logger.exception("Could not put %s back after its clip failed to move", photo_src)
        raise


def move_to_quarantine(f: ImageFile, clip: ClipInfo | None = None) -> str:
    """Move the file into `<its folder>/_quarantine/` and mark the row quarantined.

    Never overwrites a file already quarantined under the same name (the row keeps its original
    `filename`, which is what Restore puts it back under). A Live Photo's `clip` (unless
    `shared`) moves with it under the photo's quarantine stem, chosen so both names are free; if
    the clip move fails the photo is put back and the row is untouched. No commit.
    """
    q_dir = os.path.join(os.path.dirname(f.path), "_quarantine")
    os.makedirs(q_dir, exist_ok=True)
    moving_clip = clip is not None and not clip.shared
    if moving_clip:
        stem, ext = os.path.splitext(os.path.basename(f.path))
        clip_ext = os.path.splitext(clip.path)[1]
        stem = _free_stem(q_dir, stem, (ext, clip_ext), f.id)
        dest = os.path.join(q_dir, stem + ext)
    else:
        dest = os.path.join(q_dir, _free_name(q_dir, os.path.basename(f.path), f.id))
    if moving_clip:
        _move_pair(f.path, dest, clip.path, os.path.join(q_dir, stem + clip_ext))
    else:
        _move_pair(f.path, dest, None, None)
    f.path = dest
    f.status = ImageStatus.QUARANTINED
    return dest


def restore_from_quarantine(f: ImageFile, clip: ClipInfo | None = None) -> tuple[str, int]:
    """Move a quarantined photo (and its `clip`) back to the folder above `_quarantine/`.

    Returns the restored path and the clip bytes restored. Both destinations are checked before
    anything moves: if either name is taken, raises `RestoreConflict` and moves nothing. If the
    clip move fails the photo is put back. No commit.
    """
    original_dir = os.path.dirname(os.path.dirname(f.path))  # up from _quarantine/
    dest = os.path.join(original_dir, f.filename)
    targets = [dest]
    if clip is not None:
        clip_dest = os.path.join(
            original_dir, os.path.splitext(f.filename)[0] + os.path.splitext(clip.path)[1]
        )
        targets.append(clip_dest)
    for target in targets:
        if os.path.exists(target):
            raise RestoreConflict(os.path.basename(target))
    _move_pair(f.path, dest, clip.path if clip is not None else None, clip_dest if clip else None)
    f.path = dest
    f.status = ImageStatus.SCANNED
    return dest, clip.size if clip is not None else 0


def delete_image_files(f: ImageFile, clip: ClipInfo | None) -> int:
    """Remove the photo (if present) and a non-shared `clip`; returns the clip bytes removed.

    Does not touch the row (callers use `forget_image_row`). No commit.
    """
    if os.path.exists(f.path):
        os.remove(f.path)
    if clip is not None and not clip.shared and os.path.exists(clip.path):
        os.remove(clip.path)
        return clip.size
    return 0


def forget_image_row(db: Session, f: ImageFile) -> None:
    """Drop an image's row, detections and thumbnail (not the file itself). No commit."""
    thumb = os.path.join(image_scanner.THUMBNAIL_DIR, f"{f.id}.jpg")
    if os.path.exists(thumb):
        os.remove(thumb)
    db.query(ImageDetection).filter(ImageDetection.image_id == f.id).delete()
    db.delete(f)
