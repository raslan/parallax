"""Videos that vanished or were removed: detect missing files, delete, download again, forget."""

import os
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy.orm import Session

from app.models.show import Show, ShowSource, ShowVideo, ShowVideoState
from app.services import show_files, show_records
from app.services.observatory_data import letting_go

_LIVE = (
    ShowVideoState.DOWNLOADING,
    ShowVideoState.HELD,
    ShowVideoState.FILED,
    ShowVideoState.MISSING,
    ShowVideoState.FAILED,
)


_WINDOW = 30.0
_last_run: dict[int, float] = {}


class HealthError(Exception):
    status = 409


class MoveError(HealthError):
    pass


_running: set[int] = set()
_gate = threading.Lock()


def forget_throttle(show_id: int) -> None:
    _last_run.pop(show_id, None)


def locked(show_id: int) -> bool:
    return show_id in _running


def hold(show_id: int) -> None:
    """For work that ends in another thread; `let_go` ends it. Otherwise use `exclusive`."""
    with _gate:
        if show_id in _running:
            raise MoveError("A move is already running for this show.")
        _running.add(show_id)


def let_go(show_id: int) -> None:
    with _gate:
        _running.discard(show_id)


@contextmanager
def exclusive(show_id: int) -> Iterator[None]:
    """Held while files of a show are being moved or removed; a second holder is refused."""
    hold(show_id)
    try:
        yield
    finally:
        let_go(show_id)


def folder_usable(folder: str) -> bool:
    """False for a folder that is gone or empty, as an unmounted drive's mount point is."""
    try:
        return bool(os.listdir(folder))
    except OSError:
        return False


def refresh_missing(db: Session, show: Show, *, throttle: bool = False) -> list[ShowVideo]:
    """Marks filed videos whose file is gone as missing and restores ones that came back.
    Returns the videos that changed. Stats only; touches nothing when the show folder or a
    season folder is unusable, or while a move holds the show. `throttle` skips it when it ran
    for this show a moment ago."""
    if locked(show.id):
        return []
    if throttle and time.monotonic() - _last_run.get(show.id, -_WINDOW) < _WINDOW:
        return []
    _last_run[show.id] = time.monotonic()
    if not folder_usable(show.folder):
        return []
    changed: list[ShowVideo] = []
    rows = db.query(ShowVideo).filter(
        ShowVideo.show_id == show.id,
        ShowVideo.state.in_([ShowVideoState.FILED, ShowVideoState.MISSING]),
        ShowVideo.path.is_not(None),
    )
    usable: dict[str, bool] = {}
    for v in rows:
        folder = os.path.dirname(v.path or "")
        if folder not in usable:
            usable[folder] = folder_usable(folder)
        if not usable[folder]:
            continue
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


def inside(show: Show, path: str) -> bool:
    root = os.path.realpath(show.folder)
    return os.path.realpath(path).startswith(root + os.sep)


def delete_video(db: Session, show: Show, video: ShowVideo) -> ShowVideo:
    """Removes the file, its info file and subtitles; the record stays, so it is not fetched."""
    if video.state not in (ShowVideoState.FILED, ShowVideoState.MISSING) or not video.path:
        raise HealthError("Only a video in the show can be deleted.")
    if not inside(show, video.path):
        raise HealthError("This file is outside the show folder, so it was left alone.")
    remove_files(video.path)
    video.state, video.path = ShowVideoState.DELETED, None
    db.commit()
    return video


def remove_files(path: str) -> None:
    folder, name = os.path.split(path)
    if os.path.isdir(folder):
        own = show_files.sidecars(folder, name, (".nfo", *show_files.SUBTITLE_EXTENSIONS))
        for other in [name, *own]:
            if os.path.exists(os.path.join(folder, other)):
                with letting_go(os.path.join(folder, other)):
                    os.remove(os.path.join(folder, other))


_REMOVABLE = (
    ShowVideoState.FILED,
    ShowVideoState.MISSING,
    ShowVideoState.HELD,
    ShowVideoState.REJECTED,
    ShowVideoState.SKIPPED,
    ShowVideoState.FAILED,
)


def source_videos(db: Session, source: ShowSource) -> list[ShowVideo]:
    """The source's records a removal can delete: the ones the show lists, so not those already
    deleted nor the skipped ones with an error, which are hidden."""
    return (
        db.query(ShowVideo)
        .filter(
            ShowVideo.source_id == source.id,
            ShowVideo.state.in_(_REMOVABLE),
            ~((ShowVideo.state == ShowVideoState.SKIPPED) & ShowVideo.last_error.is_not(None)),
        )
        .all()
    )


def redownload(db: Session, show: Show, video: ShowVideo) -> ShowVideo:
    """Queues a missing or deleted video for the next sync, into the same season and episode. A
    deleted one whose number has been taken gets the next free one."""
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
    note = ""
    if clash:
        if video.state == ShowVideoState.MISSING or video.season is None:
            raise HealthError("This season and episode number is now taken by another video.")
        video.episode = show_records.next_episode(db, show.id, video.season)
        note = f" It takes episode {video.episode}, because its old number is in use."
    video.state, video.path = ShowVideoState.FAILED, None
    video.last_error = f"Waiting to be downloaded again at the next sync.{note}"
    db.commit()
    return video


def bulk(db: Session, show: Show, video_ids: list[int], act) -> tuple[list[int], list[int]]:
    """Applies `act(db, show, video)` to each of the show's videos named, in the order given.
    A video that is not the show's, or that `act` refuses, is skipped; the rest still go."""
    found = {
        v.id: v
        for v in db.query(ShowVideo).filter(
            ShowVideo.show_id == show.id, ShowVideo.id.in_(video_ids)
        )
    }
    done: list[int] = []
    skipped: list[int] = []
    for video_id in dict.fromkeys(video_ids):
        video = found.get(video_id)
        try:
            if video is None:
                raise HealthError("Not in this show.")
            act(db, show, video)
            done.append(video_id)
        except (HealthError, OSError):
            db.rollback()
            skipped.append(video_id)
    return done, skipped


def forget(db: Session, show: Show, video: ShowVideo) -> None:
    """Drops the record: the video counts as new again and its episode number is free."""
    if video.state not in (ShowVideoState.MISSING, ShowVideoState.DELETED, ShowVideoState.FAILED):
        raise HealthError("Only a missing, deleted or failed video can be forgotten.")
    db.delete(video)
    db.commit()
