"""Approving or rejecting the videos a source holds for review."""

import os
import shutil

from sqlalchemy.orm import Session

from app.models.show import Show, ShowVideo, ShowVideoState
from app.services import show_files, show_records

_TAKEN = (
    ShowVideoState.DOWNLOADING,
    ShowVideoState.HELD,
    ShowVideoState.FILED,
    ShowVideoState.MISSING,
)
_PARTIAL = (".part", ".ytdl", ".temp")


class ReviewError(Exception):
    status = 409


class NotHeld(ReviewError):
    pass


class SlotTaken(ReviewError):
    pass


class FileGone(ReviewError):
    pass


def _held_file(show: Show, video: ShowVideo) -> str:
    if video.state != ShowVideoState.HELD or not video.path:
        raise NotHeld("This video is not waiting for review.")
    pending = os.path.realpath(os.path.join(show.folder, ".pending"))
    path = os.path.realpath(video.path)
    if not path.startswith(pending + os.sep):
        raise NotHeld("This video is not in the review folder.")
    return path


def approve(
    db: Session, show: Show, video: ShowVideo, *, season: int | None, episode: int | None
) -> ShowVideo:
    path = _held_file(show, video)
    if not os.path.isfile(path):
        raise FileGone("The held file is no longer there.")
    if video.episode is None:
        show_records.assign(db, show, [video])
    season = season or video.season or 1
    episode = episode or video.episode or 1
    clash = (
        db.query(ShowVideo.id)
        .filter(
            ShowVideo.show_id == show.id,
            ShowVideo.id != video.id,
            ShowVideo.season == season,
            ShowVideo.episode == episode,
            ShowVideo.state.in_(_TAKEN),
        )
        .first()
    )
    if clash:
        raise SlotTaken(f"Season {season} episode {episode} is already taken.")
    video.season, video.episode = season, episode
    show_files.file_video(db, show, video, path)
    video.state = ShowVideoState.FILED
    db.commit()
    return video


def approve_all(db: Session, show: Show, video_ids: list[int] | None = None) -> int:
    """Approves held videos with their proposed numbers; one that cannot be filed stays held."""
    query = db.query(ShowVideo).filter(
        ShowVideo.show_id == show.id, ShowVideo.state == ShowVideoState.HELD
    )
    if video_ids is not None:
        query = query.filter(ShowVideo.id.in_(video_ids))
    approved = 0
    for v in query.order_by(ShowVideo.season, ShowVideo.episode, ShowVideo.id).all():
        try:
            approve(db, show, v, season=None, episode=None)
            approved += 1
        except (ReviewError, OSError):
            db.rollback()
    return approved


def _remove_leftovers(path: str) -> None:
    folder, name = os.path.split(path)
    stem = os.path.splitext(name)[0]
    for other in os.listdir(folder):
        if other == name or other.startswith(stem + "."):
            os.remove(os.path.join(folder, other))
    staging = os.path.basename(folder).startswith("sync-")
    if staging and all(f.endswith(_PARTIAL) for f in os.listdir(folder)):
        shutil.rmtree(folder, ignore_errors=True)


def reject(db: Session, show: Show, video: ShowVideo) -> ShowVideo:
    path = _held_file(show, video)
    if os.path.isfile(path):
        _remove_leftovers(path)
    video.state, video.path = ShowVideoState.REJECTED, None
    db.commit()
    return video
