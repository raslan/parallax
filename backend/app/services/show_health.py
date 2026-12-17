"""Videos that vanished or were removed: detect missing files, delete, download again, forget."""

import os

from sqlalchemy.orm import Session

from app.models.show import Show, ShowVideo, ShowVideoState
from app.services import show_files

_LIVE = (
    ShowVideoState.DOWNLOADING,
    ShowVideoState.HELD,
    ShowVideoState.FILED,
    ShowVideoState.MISSING,
    ShowVideoState.FAILED,
)


class HealthError(Exception):
    status = 409


def folder_usable(folder: str) -> bool:
    """False for a folder that is gone or empty, as an unmounted drive's mount point is."""
    try:
        return bool(os.listdir(folder))
    except OSError:
        return False


def refresh_missing(db: Session, show: Show) -> list[ShowVideo]:
    """Marks filed videos whose file is gone as missing and restores ones that came back.
    Returns the videos that changed. Stats only; touches nothing when the folder is unusable."""
    if not folder_usable(show.folder):
        return []
    changed: list[ShowVideo] = []
    rows = db.query(ShowVideo).filter(
        ShowVideo.show_id == show.id,
        ShowVideo.state.in_([ShowVideoState.FILED, ShowVideoState.MISSING]),
        ShowVideo.path.is_not(None),
    )
    for v in rows:
        present = v.path is not None and os.path.isfile(v.path)
        if v.state == ShowVideoState.FILED and not present:
            v.state = ShowVideoState.MISSING
        elif v.state == ShowVideoState.MISSING and present:
            v.state = ShowVideoState.FILED
        else:
            continue
        changed.append(v)
    if changed:
        db.commit()
    return changed


def _inside(show: Show, path: str) -> bool:
    root = os.path.realpath(show.folder)
    return os.path.realpath(path).startswith(root + os.sep)


def delete_video(db: Session, show: Show, video: ShowVideo) -> ShowVideo:
    """Removes the file, its info file and subtitles; the record stays, so it is not fetched."""
    if video.state not in (ShowVideoState.FILED, ShowVideoState.MISSING) or not video.path:
        raise HealthError("Only a video in the show can be deleted.")
    if not _inside(show, video.path):
        raise HealthError("This file is outside the show folder, so it was left alone.")
    folder, name = os.path.split(video.path)
    stem = os.path.splitext(name)[0]
    if os.path.isdir(folder):
        for other in os.listdir(folder):
            lower = other.lower()
            sidecar = other.startswith(stem + ".") and lower.endswith(
                (".nfo", *show_files.SUBTITLE_EXTENSIONS)
            )
            if other == name or sidecar:
                os.remove(os.path.join(folder, other))
    video.state, video.path = ShowVideoState.DELETED, None
    db.commit()
    return video


def redownload(db: Session, show: Show, video: ShowVideo) -> ShowVideo:
    """Queues a missing or deleted video for the next sync, into the same season and episode."""
    if video.state not in (ShowVideoState.MISSING, ShowVideoState.DELETED):
        raise HealthError("Only a missing or deleted video can be downloaded again.")
    if video.source_id is None:
        raise HealthError(
            "This video's source was removed, so it cannot be fetched again. "
            "Add the source back, then forget the video to bring it in as new."
        )
    clash = (
        db.query(ShowVideo.id)
        .filter(
            ShowVideo.show_id == show.id,
            ShowVideo.id != video.id,
            ShowVideo.season == video.season,
            ShowVideo.episode == video.episode,
            ShowVideo.state.in_(_LIVE),
        )
        .first()
    )
    if clash:
        raise HealthError("This season and episode number is now taken by another video.")
    video.state, video.path = ShowVideoState.FAILED, None
    db.commit()
    return video


def forget(db: Session, show: Show, video: ShowVideo) -> None:
    """Drops the record: the video counts as new again and its episode number is free."""
    if video.state not in (ShowVideoState.MISSING, ShowVideoState.DELETED):
        raise HealthError("Only a missing or deleted video can be forgotten.")
    db.delete(video)
    db.commit()
