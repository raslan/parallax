"""Deleting a whole show: its records always, its files only when asked, never recursively."""

import os
from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.models.download import Download
from app.models.show import Show, ShowSeason, ShowVideo, ShowVideoState
from app.services import artwork, show_files, show_health, show_staging
from app.services.observatory_data import letting_go

_EXTRAS = (".nfo", *show_files.SUBTITLE_EXTENSIONS)
_SHOW_FILES = ("tvshow.nfo", ".pending/.ignore", ".pending/.nomedia")


@dataclass
class Plan:
    videos: list[ShowVideo]
    files: list[str]
    dirs: set[str]
    listed: int


def _seasons(db: Session, show: Show) -> set[int]:
    rows = db.query(ShowSeason.season).filter_by(show_id=show.id)
    seasons = {s for (s,) in rows}
    seen = db.query(ShowVideo.season).filter_by(show_id=show.id).distinct()
    return seasons | {s for (s,) in seen if s is not None}


def _listed(v: ShowVideo) -> bool:
    hidden = v.state == ShowVideoState.SKIPPED and v.last_error is not None
    return v.state != ShowVideoState.DELETED and not hidden


def plan(db: Session, show: Show, *, skip_outside: bool = False) -> Plan:
    """Every file the show tracks or wrote, and the folders that may be left empty by removing
    them. Refuses when a tracked path is outside the show folder, or leaves it out."""
    videos = db.query(ShowVideo).filter(ShowVideo.show_id == show.id).all()
    root = os.path.normpath(show.folder)
    files: set[str] = set()
    dirs: set[str] = {os.path.join(root, ".pending")}
    tracked = {v.path for v in videos if v.path} | set(show_staging.unfiled(db, show.id).values())
    for path in tracked:
        if not show_health.inside(show, path):
            if skip_outside:
                continue
            raise show_health.MoveError(
                "A file is outside the show folder, so nothing was deleted."
            )
        folder, name = os.path.split(os.path.normpath(path))
        dirs.add(folder)
        if os.path.isdir(folder):
            names = [name, *show_files.sidecars(folder, name, _EXTRAS)]
            files |= {os.path.join(folder, n) for n in names}
    for rel in _SHOW_FILES:
        files.add(os.path.join(root, *rel.split("/")))
    for season in _seasons(db, show):
        for path, _ in artwork.artwork_paths(root, season):
            files.add(path)
        folder = show_files.season_dir(root, season)
        dirs.add(folder)
        files.add(os.path.join(folder, "season.nfo"))
    files |= {os.path.join(root, os.path.basename(p)) for p, _ in artwork.artwork_paths(root, 1)}
    for (out,) in db.query(Download.output_dir).filter(Download.show_id == show.id):
        if out and show_health.inside(show, out):
            dirs.add(os.path.normpath(out))
    return Plan(
        videos=videos,
        files=sorted(f for f in files if os.path.isfile(f)),
        dirs=dirs,
        listed=sum(1 for v in videos if _listed(v)),
    )


def folder_stays(show: Show, p: Plan) -> bool:
    """True when something the show does not track would keep its folder after a delete."""
    root = os.path.normpath(show.folder)
    gone = set(p.files)
    for here, dirnames, filenames in os.walk(root):
        if any(os.path.join(here, d) not in p.dirs for d in dirnames):
            return True
        if any(os.path.join(here, f) not in gone for f in filenames):
            return True
    return False


def preview(db: Session, show: Show) -> tuple[int, int, bool]:
    """The records the show lists, the video files on disk, and whether its folder would stay."""
    p = plan(db, show)
    on_disk = sum(1 for v in p.videos if v.path and os.path.isfile(v.path))
    return p.listed, on_disk, os.path.isdir(show.folder) and folder_stays(show, p)


def _tombstone(db: Session, videos: list[ShowVideo]) -> None:
    for v in videos:
        v.state, v.path = ShowVideoState.DELETED, None
    db.commit()


def _remove_files(db: Session, p: Plan) -> None:
    """Video files first. A failure keeps the show and the records, and marks the videos whose
    files are gone as deleted so a sync before the retry does not fetch them again."""
    gone: list[ShowVideo] = []
    try:
        for v in p.videos:
            if v.path:
                show_health.remove_files(v.path)
                gone.append(v)
        for path in p.files:
            if os.path.exists(path):
                with letting_go(path):
                    os.remove(path)
    except OSError:
        _tombstone(db, gone)
        raise


def _tidy(show: Show, p: Plan) -> None:
    root = os.path.normpath(show.folder)
    for folder in sorted(p.dirs, key=len, reverse=True):
        if folder != root and show_health.inside(show, folder):
            try:
                os.rmdir(folder)
            except OSError:
                pass
    try:
        os.rmdir(root)
    except OSError:
        pass


def delete_show(db: Session, show: Show, delete_files: bool) -> None:
    """Deletes the show's records and its hidden download rows; with `delete_files` also every
    file it tracks, the empty folders left, and its own folder only if nothing else is in it."""
    with show_health.exclusive(show.id):
        p = plan(db, show) if delete_files else None
        if p:
            _remove_files(db, p)
        db.query(Download).filter(Download.show_id == show.id).delete(synchronize_session=False)
        db.query(ShowVideo).filter_by(show_id=show.id).delete(synchronize_session=False)
        db.query(ShowSeason).filter_by(show_id=show.id).delete(synchronize_session=False)
        db.delete(show)
        db.commit()
        show_health.forget_throttle(show.id)
        if p:
            _tidy(show, p)
