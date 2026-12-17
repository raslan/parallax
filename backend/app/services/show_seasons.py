"""The per-show season registry: a season is created the first time something needs it."""

from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowSource, ShowVideo

_YEAR_LIMIT = 1000
_SECTIONS = {"shorts": ("section:shorts", "Shorts"), "live": ("section:live", "Live streams")}


def next_free(db: Session, show: Show) -> int:
    """The number a new non-year season takes: above every one used below 1000."""
    used = [
        n
        for (n,) in db.query(ShowSeason.season).filter(
            ShowSeason.show_id == show.id, ShowSeason.season < _YEAR_LIMIT
        )
    ]
    used += [s.season_number for s in show.sources if s.season_rule in ("fixed", "cuts")]
    return max(used, default=0) + 1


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


def season_for(db: Session, show: Show, source: ShowSource, video: ShowVideo, section: str) -> int:
    key, title, number = _identify(source, video, section)
    row = db.query(ShowSeason).filter_by(show_id=show.id, key=key).first()
    if row is not None:
        return row.season
    taken = {n for (n,) in db.query(ShowSeason.season).filter_by(show_id=show.id)}
    if number is None or number in taken:
        number = next_free(db, show)
    db.add(ShowSeason(show_id=show.id, season=number, key=key, title=title))
    db.flush()
    return number
