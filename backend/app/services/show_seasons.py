"""The per-show season registry: a season is created the first time something needs it."""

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
    """Where the user's moves left the source's videos: a new video joins the season of the
    nearest one uploaded on or before it, or of the oldest one when it is older than all."""
    rows = (
        db.query(ShowVideo)
        .filter(
            ShowVideo.show_id == show.id,
            ShowVideo.source_id == source.id,
            ShowVideo.id != video.id,
            ShowVideo.section == "videos",
            ShowVideo.season.is_not(None),
            ShowVideo.season < _YEAR_LIMIT,
        )
        .all()
    )
    if not rows:
        return _ensure(db, show, f"source:{source.id}", source.title or None, source.season_number)
    mine = _age(video)
    older = [v for v in rows if _age(v) <= mine]
    pick = max(older, key=lambda v: (_age(v), v.id)) if older else min(rows, key=_age)
    return pick.season or 1


def season_for(db: Session, show: Show, source: ShowSource, video: ShowVideo, section: str) -> int:
    if source.season_rule == "cuts" and section not in _SECTIONS:
        return _cut_season(db, show, source, video)
    key, title, number = _identify(source, video, section)
    return _ensure(db, show, key, title, number)
