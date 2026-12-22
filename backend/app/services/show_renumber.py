"""Renumbering the season a source owns: its folder, files, NFOs and records, as one unit."""

import os
import shutil
from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import show_files, show_health, show_move, show_seasons

MoveError = show_move.MoveError


@dataclass
class Preview:
    season: int | None
    to: int
    renamed: int = 0
    files: int = 0
    held: int = 0
    records: int = 0
    refusal: str | None = None


@dataclass
class _Plan:
    row: ShowSeason
    videos: list[ShowVideo]
    preview: Preview


def _plan(db: Session, show: Show, source: ShowSource, to: int) -> _Plan:
    if source.season_rule not in ("fixed", "cuts"):
        raise MoveError("Only a source with a fixed or cuts season rule has a season to renumber.")
    row = db.query(ShowSeason).filter_by(show_id=show.id, key=f"source:{source.id}").first()
    if row is None:
        raise MoveError("This source has no season yet, so its number can change without moving.")
    if to == row.season:
        return _Plan(row, [], Preview(row.season, to))
    if to in show_seasons.used_numbers(db, show, skip_source=source.id):
        raise MoveError(
            f"Season {to} is already in use. To merge into it, use Move on the episode table."
        )
    name = os.path.basename(show_files.season_dir(show.folder, to))
    if os.path.exists(show_files.season_dir(show.folder, to)):
        raise MoveError(f"A folder named {name} already exists in the show folder.")
    show_move.check_downloads(db, show, {row.season})
    videos = db.query(ShowVideo).filter_by(show_id=show.id, season=row.season).all()
    filed = [v for v in videos if v.state == ShowVideoState.FILED]
    show_move.check_files(show, filed)
    missing = sum(1 for v in videos if v.state == ShowVideoState.MISSING)
    held = sum(1 for v in videos if v.state == ShowVideoState.HELD)
    return _Plan(
        row,
        videos,
        Preview(
            row.season,
            to,
            renamed=len(filed) + missing,
            files=len(filed),
            held=held,
            records=len(videos) - len(filed) - missing - held,
        ),
    )


def preview(db: Session, show: Show, source: ShowSource, to: int) -> Preview:
    """What renumbering would touch, or the reason it would be refused. Changes nothing."""
    if show_health.locked(show.id):
        return Preview(None, to, refusal="A move is already running for this show.")
    try:
        return _plan(db, show, source, to).preview
    except MoveError as e:
        return Preview(None, to, refusal=str(e))


def _apply(db: Session, show: Show, plan: _Plan, to: int, journal: show_files.Journal) -> None:
    old = os.path.normpath(show_files.season_dir(show.folder, plan.row.season))
    new = show_files.season_dir(show.folder, to)
    if os.path.isdir(old):
        shutil.move(old, new)
        journal.moved.append((old, new))
        stored = db.query(ShowVideo).filter(
            ShowVideo.show_id == show.id, ShowVideo.path.is_not(None)
        )
        for v in stored:
            if os.path.dirname(os.path.normpath(v.path or "")) == old:
                v.path = os.path.join(new, os.path.basename(v.path or ""))
    plan.row.season = to
    db.flush()
    for v in sorted(plan.videos, key=lambda v: (v.episode or 0, v.id)):
        episode = v.episode or 1
        if v.state == ShowVideoState.FILED:
            v.path = show_files.relocate(db, show, v, to, episode, journal)
        elif v.state == ShowVideoState.MISSING and v.path:
            v.path = show_files.renamed_path(show, v, to, episode)
        v.season = to
    db.flush()
    show_files.rewrite_season_nfo(show, to, plan.row.title, journal)


def renumber(db: Session, show: Show, source: ShowSource, to: int) -> Preview:
    """Gives the season the source owns a new number, renaming its folder, files and NFOs, and
    the records of every video in it. Held videos keep their files and take the new number as a
    record. The target must be free. Nothing changes if it fails."""
    with show_move.exclusive(show.id):
        plan = _plan(db, show, source, to)
        journal = show_files.Journal()
        try:
            if to != plan.row.season:
                _apply(db, show, plan, to, journal)
            source.season_number = to
            db.commit()
        except BaseException:
            journal.undo()
            db.rollback()
            raise
        journal.follow()
        return plan.preview
