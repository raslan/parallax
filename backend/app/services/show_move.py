"""Moving videos to another season of a show: files, NFOs and records in one pass."""

import os
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import show_files, show_health, show_seasons

_CARRY = (
    ShowVideoState.FILED,
    ShowVideoState.MISSING,
    ShowVideoState.DELETED,
    ShowVideoState.HELD,
    ShowVideoState.FAILED,
)


_running: set[int] = set()
_gate = threading.Lock()


class MoveError(show_health.HealthError):
    pass


class NotFound(MoveError):
    status = 404


@dataclass
class Moved:
    season: int
    moved: int
    renumbered: int


def _order(v: ShowVideo) -> tuple[int, int, int]:
    return (v.season or 0, v.episode or 0, v.id)


def check_files(show: Show, movers: list[ShowVideo]) -> None:
    for v in movers:
        if v.state != ShowVideoState.FILED:
            continue
        if not v.path or not os.path.isfile(v.path) or not show_health.inside(show, v.path):
            raise MoveError(f"{v.title or 'A video'} is not where Parallax filed it.")


def season_exists(db: Session, show: Show, season: int) -> bool:
    return (
        db.query(ShowSeason.id).filter_by(show_id=show.id, season=season).first() is not None
        or db.query(ShowVideo.id).filter_by(show_id=show.id, season=season).first() is not None
    )


def check_downloads(db: Session, show: Show, seasons: set[int]) -> None:
    busy = (
        db.query(ShowVideo.id)
        .filter(
            ShowVideo.show_id == show.id,
            ShowVideo.state == ShowVideoState.DOWNLOADING,
            ShowVideo.season.in_(seasons),
        )
        .first()
    )
    if busy:
        raise MoveError("A video in these seasons is still downloading. Wait for it to finish.")


def _shifts(db: Session, show: Show, movers: list[ShowVideo]) -> list[tuple[ShowVideo, int]]:
    """The videos left behind that take a lower number to close the gaps the move opens."""
    ids = {v.id for v in movers}
    out: list[tuple[ShowVideo, int]] = []
    for season in {v.season for v in movers}:
        gone = sorted(v.episode for v in movers if v.season == season and v.episode is not None)
        left = (
            db.query(ShowVideo)
            .filter(
                ShowVideo.show_id == show.id,
                ShowVideo.season == season,
                ShowVideo.episode.is_not(None),
                ShowVideo.state.in_(_CARRY),
                ShowVideo.id.not_in(ids),
            )
            .order_by(ShowVideo.episode)
        )
        for v in left:
            drop = sum(1 for e in gone if e < (v.episode or 0))
            if drop:
                out.append((v, (v.episode or 0) - drop))
    return out


def tidy(show: Show, seasons: list[int]) -> None:
    for season in seasons:
        folder = show_files.season_dir(show.folder, season)
        try:
            names = os.listdir(folder)
            if set(names) <= {"season.nfo", "folder.jpg"}:
                for n in names:
                    os.remove(os.path.join(folder, n))
                os.rmdir(folder)
        except OSError:
            continue


def _apply(
    db: Session,
    show: Show,
    movers: list[ShowVideo],
    shifts: list[tuple[ShowVideo, int]],
    target: int | None,
    journal: show_files.Journal,
) -> tuple[int, int, list[int]]:
    if target is None:
        target = show_seasons.next_free(db, show)
        db.add(ShowSeason(show_id=show.id, season=target, key=f"moved:{target}", title=None))
        db.flush()
    last = (
        db.query(func.max(ShowVideo.episode))
        .filter(ShowVideo.show_id == show.id, ShowVideo.season == target)
        .scalar()
        or 0
    )
    # Movers go first so a shifted name never lands on one still in use.
    plan = [(v, target, last + i) for i, v in enumerate(movers, 1)]
    plan += [(v, v.season or 0, ep) for v, ep in shifts]
    sources = {v.season for v in movers if v.season is not None}
    for v, season, episode in plan:
        if v.state == ShowVideoState.FILED:
            v.path = show_files.relocate(db, show, v, season, episode, journal)
        v.season, v.episode = season, episode
    db.flush()
    emptied = [
        s
        for s in sources
        if db.query(ShowVideo.id).filter_by(show_id=show.id, season=s).first() is None
    ]
    if emptied:
        db.query(ShowSeason).filter(
            ShowSeason.show_id == show.id, ShowSeason.season.in_(emptied)
        ).delete(synchronize_session=False)
    return target, len(shifts), emptied


def _move(db: Session, show: Show, movers: list[ShowVideo], target: int | None) -> Moved:
    movers = sorted(movers, key=_order)
    sources = {v.season for v in movers if v.season is not None}
    if target is not None:
        if target in sources:
            raise MoveError(f"A video is already in season {target}.")
        if not season_exists(db, show, target):
            raise NotFound(f"Season {target} does not exist in this show.")
    check_downloads(db, show, sources | ({target} if target is not None else set()))
    shifts = _shifts(db, show, movers)
    check_files(show, [*movers, *(v for v, _ in shifts)])
    journal = show_files.Journal()
    try:
        season, renumbered, emptied = _apply(db, show, movers, shifts, target, journal)
        db.commit()
    except BaseException:
        journal.undo()
        db.rollback()
        raise
    tidy(show, emptied)
    return Moved(season=season, moved=len(movers), renumbered=renumbered)


def _fetch(db: Session, show: Show, ids: list[int]) -> list[ShowVideo]:
    rows = db.query(ShowVideo).filter(ShowVideo.show_id == show.id, ShowVideo.id.in_(ids)).all()
    if len({v.id for v in rows}) != len(set(ids)):
        raise NotFound("A video is not in this show.")
    return rows


@contextmanager
def exclusive(show_id: int) -> Iterator[None]:
    with _gate:
        if show_id in _running:
            raise MoveError("A move is already running for this show.")
        _running.add(show_id)
    try:
        yield
    finally:
        with _gate:
            _running.discard(show_id)


def delete_source_videos(db: Session, show: Show, source: ShowSource) -> int:
    """Deletes the source's videos with their files and sidecars (held ones too) and their
    records, then the season folders and registry rows left empty. Returns how many went.
    If a file cannot be removed, the ones already gone lose their records and the rest stay."""
    with exclusive(show.id):
        videos = show_health.source_videos(db, source)
        for v in videos:
            if v.path and not show_health.inside(show, v.path):
                raise MoveError("A file is outside the show folder, so nothing was deleted.")
        seasons = {v.season for v in videos if v.season is not None}
        try:
            for v in videos:
                if v.path:
                    show_health.remove_files(v.path)
                db.delete(v)
            db.flush()
        except OSError:
            db.commit()
            raise
        emptied = [
            s
            for s in seasons
            if db.query(ShowVideo.id).filter_by(show_id=show.id, season=s).first() is None
        ]
        if emptied:
            db.query(ShowSeason).filter(
                ShowSeason.show_id == show.id, ShowSeason.season.in_(emptied)
            ).delete(synchronize_session=False)
        db.commit()
        tidy(show, emptied)
        return len(videos)


def move_videos(db: Session, show: Show, video_ids: list[int], target: int | None) -> Moved:
    """Moves filed videos to an existing season, or a new one when `target` is None, after the
    target's own episodes. Seasons they leave close the gaps. Nothing changes if it fails."""
    with exclusive(show.id):
        movers = _fetch(db, show, video_ids)
        for v in movers:
            if v.state != ShowVideoState.FILED:
                raise MoveError("Only videos filed in the show can be moved.")
        return _move(db, show, movers, target)


def cut_here(db: Session, show: Show, video_id: int) -> Moved:
    """Starts a new season at a filed video: it and every later episode of its season move."""
    with exclusive(show.id):
        return _cut(db, show, video_id)


def _cut(db: Session, show: Show, video_id: int) -> Moved:
    (video,) = _fetch(db, show, [video_id])
    if video.state != ShowVideoState.FILED or video.season is None or video.episode is None:
        raise MoveError("Only a video filed in the show can start a season.")
    later = (
        db.query(ShowVideo)
        .filter(
            ShowVideo.show_id == show.id,
            ShowVideo.season == video.season,
            ShowVideo.episode > video.episode,
            ShowVideo.state.in_(_CARRY),
        )
        .all()
    )
    return _move(db, show, [video, *later], None)
