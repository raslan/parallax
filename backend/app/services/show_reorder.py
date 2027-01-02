"""Setting a show's whole episode layout at once: order within seasons and moves across them."""

import os
import shutil
import tempfile
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowVideo, ShowVideoState
from app.services import show_files, show_move, show_seasons
from app.services.show_move import MoveError, NotFound


@dataclass
class SeasonLayout:
    season: int | None
    video_ids: list[int]


@dataclass
class Reordered:
    changed: int = 0
    created: list[int] = field(default_factory=list)
    emptied: list[int] = field(default_factory=list)
    removed: list[int] = field(default_factory=list)


def _filed(db: Session, show: Show) -> dict[int, ShowVideo]:
    rows = db.query(ShowVideo).filter_by(show_id=show.id, state=ShowVideoState.FILED).all()
    return {v.id: v for v in rows}


def _validate(db: Session, show: Show, layout: list[SeasonLayout]) -> dict[int, ShowVideo]:
    filed = _filed(db, show)
    ids = [i for s in layout for i in s.video_ids]
    if len(set(ids)) != len(ids):
        raise MoveError("A video is listed twice.")
    other = set(ids) - filed.keys()
    if other:
        known = db.query(ShowVideo.id).filter(ShowVideo.show_id == show.id, ShowVideo.id.in_(other))
        if known.count() != len(other):
            raise NotFound("A video is not in this show.")
        raise MoveError("Only videos filed in the show can be reordered.")
    if set(ids) != filed.keys():
        raise MoveError("The layout must list every filed video of the show.")
    numbers = [s.season for s in layout if s.season is not None]
    if len(set(numbers)) != len(numbers):
        raise MoveError("A season is listed twice.")
    for n in numbers:
        if not show_move.season_exists(db, show, n):
            raise NotFound(f"Season {n} does not exist in this show.")
    return filed


def _current(filed: dict[int, ShowVideo], season: int) -> list[int]:
    rows = [v for v in filed.values() if v.season == season]
    return [v.id for v in sorted(rows, key=lambda v: (v.episode or 0, v.id))]


def _numbers(db: Session, show: Show, season: int, count: int) -> list[int]:
    """The lowest numbers from 1 that the season's other records (held, missing...) do not hold.
    A deleted one holds none."""
    held = {
        e
        for (e,) in db.query(ShowVideo.episode).filter(
            ShowVideo.show_id == show.id,
            ShowVideo.season == season,
            ShowVideo.state.not_in([ShowVideoState.FILED, ShowVideoState.DELETED]),
            ShowVideo.episode.is_not(None),
        )
    }
    out: list[int] = []
    n = 0
    while len(out) < count:
        n += 1
        if n not in held:
            out.append(n)
    return out


def _plan(
    db: Session, show: Show, layout: list[SeasonLayout], filed: dict[int, ShowVideo], res: Reordered
) -> list[tuple[ShowVideo, int, int]]:
    plan: list[tuple[ShowVideo, int, int]] = []
    for entry in layout:
        if entry.season is not None and entry.video_ids == _current(filed, entry.season):
            continue
        if entry.season is None:
            if not entry.video_ids:
                continue
            season = show_seasons.next_free(db, show)
            db.add(ShowSeason(show_id=show.id, season=season, key=f"moved:{season}", title=None))
            db.flush()
            res.created.append(season)
        else:
            season = entry.season
        for vid, ep in zip(
            entry.video_ids, _numbers(db, show, season, len(entry.video_ids)), strict=False
        ):
            v = filed[vid]
            if (v.season, v.episode) != (season, ep):
                plan.append((v, season, ep))
    return plan


def _emptied(db: Session, show: Show, layout: list[SeasonLayout]) -> list[int]:
    out = []
    for entry in layout:
        s = entry.season
        if s is not None and not entry.video_ids:
            left = db.query(ShowVideo.id).filter(
                ShowVideo.show_id == show.id,
                ShowVideo.season == s,
                ShowVideo.state != ShowVideoState.FILED,
            )
            if left.first() is None:
                out.append(s)
    return out


def _apply(
    db: Session,
    show: Show,
    plan: list[tuple[ShowVideo, int, int]],
    journal: show_files.Journal,
) -> str:
    """Returns the stage folder; the caller removes it once the commit has succeeded, because a
    rollback needs it to move the files back."""
    stage = tempfile.mkdtemp(dir=show.folder, prefix=".reorder-")
    journal.made_dirs.append(stage)
    for v, _, _ in plan:
        v.path = show_files.stash(v, os.path.join(stage, str(v.id)), journal)
    for v, season, episode in plan:
        v.path = show_files.relocate(db, show, v, season, episode, journal)
        v.season, v.episode = season, episode
    return stage


def reorder(
    db: Session, show: Show, layout: list[SeasonLayout], drop: list[int], dry_run: bool = False
) -> Reordered:
    """Gives each season's filed videos the order listed, numbering them from 1 (skipping numbers
    the season's other records hold), moving them across seasons and renaming their files.
    Seasons whose list is unchanged are left alone. Nothing changes if it fails."""
    with show_move.exclusive(show.id):
        filed = _validate(db, show, layout)
        res = Reordered(emptied=_emptied(db, show, layout))
        bad = set(drop) - set(res.emptied)
        if bad:
            raise MoveError(f"Season {min(bad)} is not left empty, so it cannot be removed.")
        journal = show_files.Journal()
        try:
            plan = _plan(db, show, layout, filed, res)
            res.changed = len(plan)
            touched = {v.season for v, _, _ in plan if v.season} | {s for _, s, _ in plan}
            show_move.check_downloads(db, show, touched)
            show_move.check_files(show, [v for v, _, _ in plan])
            if dry_run:
                db.rollback()
                return res
            stage = _apply(db, show, plan, journal)
            db.flush()
            if drop:
                db.query(ShowSeason).filter(
                    ShowSeason.show_id == show.id, ShowSeason.season.in_(drop)
                ).delete(synchronize_session=False)
            db.commit()
        except BaseException:
            journal.undo()
            db.rollback()
            raise
        journal.follow()
        shutil.rmtree(stage, ignore_errors=True)
        res.removed = sorted(drop)
        show_move.tidy(show, res.removed)
        return res
