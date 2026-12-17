"""The per-show season registry: a season is created the first time something needs it."""

import json

from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowSource, ShowVideo

_YEAR_LIMIT = 1000
_SECTIONS = {"shorts": ("section:shorts", "Shorts"), "live": ("section:live", "Live streams")}


def used_numbers(db: Session, show: Show, *, skip_source: int | None = None) -> set[int]:
    """Every non-year season number in use: registered, claimed by a source, or on a video."""
    seasons = db.query(ShowSeason.season).filter(
        ShowSeason.show_id == show.id, ShowSeason.season < _YEAR_LIMIT
    )
    videos = db.query(ShowVideo.season).filter(
        ShowVideo.show_id == show.id, ShowVideo.season < _YEAR_LIMIT
    )
    used = {n for (n,) in seasons} | {n for (n,) in videos}
    return used | {
        s.season_number
        for s in show.sources
        if s.id != skip_source and s.season_rule in ("fixed", "cuts")
    }


def next_free(db: Session, show: Show) -> int:
    """The number a new non-year season takes: above every one used below 1000."""
    return max(used_numbers(db, show), default=0) + 1


def _identify(
    source: ShowSource, video: ShowVideo, section: str
) -> tuple[str, str | None, int | None]:
    if section in _SECTIONS:
        key, title = _SECTIONS[section]
        return key, title, None
    if source.season_rule == "uploader":
        name = video.uploader or "Unknown"
        return f"uploader:{name}", name, None
    if source.season_rule == "year":
        year = (video.upload_date or "")[:4]
        if year.isdigit():
            return f"year:{year}", year, int(year)
        return "year:unknown", "Unknown year", None
    return f"source:{source.id}", source.title or None, source.season_number


def _age(video: ShowVideo) -> str:
    return video.upload_date or ""


def _cut_videos(db: Session, show: Show, source: ShowSource) -> list[tuple[int, ShowVideo]]:
    """(its number in the source's cut list, the video), oldest first."""
    ids = json.loads(source.cut_points or "[]")
    rows = {
        v.video_id: v
        for v in db.query(ShowVideo).filter(
            ShowVideo.show_id == show.id,
            ShowVideo.source_id == source.id,
            ShowVideo.video_id.in_(ids),
        )
    }
    cuts = [(i + 1, rows[vid]) for i, vid in enumerate(ids) if vid in rows]
    return sorted(cuts, key=lambda c: _age(c[1]))


def _ensure(db: Session, show: Show, key: str, title: str | None, number: int | None) -> int:
    row = db.query(ShowSeason).filter_by(show_id=show.id, key=key).first()
    if row is not None:
        return row.season
    taken = {n for (n,) in db.query(ShowSeason.season).filter_by(show_id=show.id)}
    if number is None or number in taken:
        number = next_free(db, show)
    db.add(ShowSeason(show_id=show.id, season=number, key=key, title=title))
    db.flush()
    return number


def _cut_season(db: Session, show: Show, source: ShowSource, video: ShowVideo) -> int:
    """A season starts at its cut video and runs to the next cut, so a video joins the nearest
    cut that is as old as it or older; before every cut it is in the source's first season."""
    cuts = _cut_videos(db, show, source)
    mine = _age(video)
    target = max((i for i, (_, c) in enumerate(cuts) if _age(c) <= mine), default=-1)
    result = _ensure(db, show, f"source:{source.id}", source.title or None, source.season_number)
    for n, cut in cuts[: target + 1]:
        result = _ensure(db, show, f"cut:{source.id}:{n}", cut.title or None, None)
    return result


def season_for(db: Session, show: Show, source: ShowSource, video: ShowVideo, section: str) -> int:
    if source.season_rule == "cuts" and section not in _SECTIONS:
        return _cut_season(db, show, source, video)
    key, title, number = _identify(source, video, section)
    return _ensure(db, show, key, title, number)
