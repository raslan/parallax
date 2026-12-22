"""Approving or rejecting the videos a source holds for review."""

import os
import shutil

from sqlalchemy.orm import Session

from app.models.show import Show, ShowVideo, ShowVideoState
from app.services import show_files, show_records
from app.services.observatory_data import letting_go

_TAKEN = (
    ShowVideoState.DOWNLOADING,
    ShowVideoState.HELD,
    ShowVideoState.FILED,
    ShowVideoState.MISSING,
    ShowVideoState.FAILED,
    ShowVideoState.DELETED,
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


class InvalidNumber(ReviewError):
    status = 400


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
    if (season is not None and season < 1) or (episode is not None and episode < 1):
        raise InvalidNumber("Season and episode must be 1 or more.")
    if not os.path.isfile(path):
        raise FileGone("The held file is no longer there.")
    if video.episode is None:
        show_records.assign(db, show, [video])
    season = season if season is not None else video.season or 1
    episode = episode if episode is not None else video.episode or 1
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


def approve_all(
    db: Session, show: Show, video_ids: list[int] | None = None
) -> tuple[int, list[int]]:
    """Approves held videos with their proposed numbers. Returns how many were filed and the
    ids of those that could not be; those stay held."""
    query = db.query(ShowVideo).filter(
        ShowVideo.show_id == show.id, ShowVideo.state == ShowVideoState.HELD
    )
    if video_ids is not None:
        query = query.filter(ShowVideo.id.in_(video_ids))
    approved = 0
    skipped: list[int] = []
    for v in query.order_by(ShowVideo.season, ShowVideo.episode, ShowVideo.id).all():
        video_id = v.id
        try:
            approve(db, show, v, season=None, episode=None)
            approved += 1
        except (ReviewError, OSError):
            db.rollback()
            skipped.append(video_id)
    return approved, skipped


def _sidecar_of(name: str, stem: str) -> bool:
    return name.startswith(stem + ".") and name.lower().endswith(show_files.SUBTITLE_EXTENSIONS)


def _remove_leftovers(path: str, others: list[str]) -> None:
    """Deletes the video and its subtitle files, never another held video or its subtitles."""
    folder, name = os.path.split(path)
    stem = os.path.splitext(name)[0]
    other_stems = [
        os.path.splitext(os.path.basename(p))[0] for p in others if os.path.dirname(p) == folder
    ]
    for other in os.listdir(folder):
        if os.path.join(folder, other) in others or any(
            _sidecar_of(other, s) for s in other_stems if s != stem
        ):
            continue
        if other == name or _sidecar_of(other, stem):
            with letting_go(os.path.join(folder, other)):
                os.remove(os.path.join(folder, other))
    staging = os.path.basename(folder).startswith("sync-")
    if staging and all(f.endswith(_PARTIAL) for f in os.listdir(folder)):
        shutil.rmtree(folder, ignore_errors=True)


def reject(db: Session, show: Show, video: ShowVideo) -> ShowVideo:
    path = _held_file(show, video)
    if os.path.isfile(path):
        others = [
            os.path.realpath(p)
            for (p,) in db.query(ShowVideo.path).filter(
                ShowVideo.show_id == show.id,
                ShowVideo.id != video.id,
                ShowVideo.state == ShowVideoState.HELD,
                ShowVideo.path.is_not(None),
            )
        ]
        _remove_leftovers(path, others)
    video.state, video.path = ShowVideoState.REJECTED, None
    db.commit()
    return video
