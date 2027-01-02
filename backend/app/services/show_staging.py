"""Finished downloads waiting in a show's staging folders until they are filed."""

import os
import shutil

from sqlalchemy.orm import Session

from app.models.download import Download, DownloadStatus
from app.models.show import ShowVideo, ShowVideoState

_UNFILED = (ShowVideoState.DOWNLOADING, ShowVideoState.FAILED)


def finished_file(db: Session, video: ShowVideo) -> str | None:
    """The file of a video that is downloaded but not in the show yet, or None."""
    if video.state not in _UNFILED:
        return None
    d = db.get(Download, video.download_id) if video.download_id else None
    staged = d.output_path if d and d.status == DownloadStatus.COMPLETED else None
    if staged and os.path.isfile(staged):
        return staged
    # A stop between the move into the season folder and the record leaves the file here.
    if video.path and os.path.isfile(video.path):
        return video.path
    return None


def unfiled(db: Session, show_id: int) -> dict[int, str]:
    """Video id -> file, of every finished download an earlier sync did not file."""
    rows = db.query(ShowVideo).filter(ShowVideo.show_id == show_id, ShowVideo.state.in_(_UNFILED))
    return {v.id: path for v in rows.order_by(ShowVideo.id) if (path := finished_file(db, v))}


def sweep(db: Session, show_id: int, show_folder: str) -> None:
    """Removes staging folders an earlier sync left behind, except ones holding a held video or
    a finished download."""
    pending = os.path.join(show_folder, ".pending")
    if not os.path.isdir(pending):
        return
    held = db.query(ShowVideo.path).filter(
        ShowVideo.show_id == show_id,
        ShowVideo.state == ShowVideoState.HELD,
        ShowVideo.path.is_not(None),
    )
    keep = [os.path.realpath(p) for p in [*(p for (p,) in held), *unfiled(db, show_id).values()]]
    for name in os.listdir(pending):
        folder = os.path.join(pending, name)
        if not (name.startswith("sync-") and os.path.isdir(folder)):
            continue
        root = os.path.realpath(folder) + os.sep
        if not any(p.startswith(root) for p in keep):
            shutil.rmtree(folder, ignore_errors=True)


def prune_downloads(db: Session, show_id: int) -> None:
    """Drops the hidden download rows of videos that are no longer in flight."""
    kept = unfiled(db, show_id)
    finished = [
        v
        for v in db.query(ShowVideo).filter(
            ShowVideo.show_id == show_id,
            ShowVideo.download_id.is_not(None),
            ShowVideo.state.not_in([ShowVideoState.DOWNLOADING, ShowVideoState.HELD]),
        )
        if v.id not in kept
    ]
    ids = [v.download_id for v in finished]
    for v in finished:
        v.download_id = None
    db.query(Download).filter(Download.id.in_(ids)).delete(synchronize_session=False)
    db.commit()
