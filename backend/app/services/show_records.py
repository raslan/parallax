"""What is new in a sync and which season and episode it takes."""

from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.models.show import Show, ShowSource, ShowVideo, ShowVideoState
from app.services import show_seasons
from app.services.show_listing import Entry


@dataclass
class Planned:
    entry: Entry
    source_id: int


def _newest_first(source: ShowSource) -> bool:
    return source.kind == "channel"


def _cut(source: ShowSource, entries: list[Entry]) -> tuple[list[Entry], list[Entry]]:
    """(kept, skipped) of one section of a source's first listing."""
    ordered = entries if _newest_first(source) else entries[::-1]
    if source.first_sync_mode == "latest":
        n = int(source.first_sync_value or 0)
        keep = ordered[:n]
    elif source.first_sync_mode == "from_video":
        at = next((i for i, e in enumerate(ordered) if e.video_id == source.first_sync_value), None)
        keep = ordered if at is None else ordered[: at + 1]
    else:
        return entries, []
    kept_ids = {e.video_id for e in keep}
    return (
        [e for e in entries if e.video_id in kept_ids],
        [e for e in entries if e.video_id not in kept_ids],
    )


def _split(
    source: ShowSource, entries: list[Entry], first_sync: bool
) -> tuple[list[Entry], list[Entry]]:
    if not (first_sync and source.first_synced_at is None):
        return entries, []
    kept: list[Entry] = []
    skipped: list[Entry] = []
    for section in dict.fromkeys(e.section for e in entries):
        k, s = _cut(source, [e for e in entries if e.section == section])
        kept += k
        skipped += s
    order = {id(e): i for i, e in enumerate(entries)}
    kept.sort(key=lambda e: order[id(e)])
    skipped.sort(key=lambda e: order[id(e)])
    return kept, skipped


def _classify(
    sources: list[ShowSource],
    listings: dict[int, list[Entry]],
    known_ids: set[str],
    first_sync: bool,
) -> tuple[list[Planned], list[Planned]]:
    seen = set(known_ids)
    planned: list[Planned] = []
    skipped: list[Planned] = []
    for source in sorted(sources, key=lambda s: s.position):
        fresh = []
        for e in listings.get(source.id, []):
            if e.video_id not in seen:
                seen.add(e.video_id)
                fresh.append(e)
        kept, cut = _split(source, fresh, first_sync)
        planned += [Planned(e, source.id) for e in kept]
        skipped += [Planned(e, source.id) for e in cut]
    return planned, skipped


def plan_new(
    sources: list[ShowSource],
    listings: dict[int, list[Entry]],
    known_ids: set[str],
    first_sync: bool,
) -> list[Planned]:
    return _classify(sources, listings, known_ids, first_sync)[0]


def plan_skipped(
    sources: list[ShowSource],
    listings: dict[int, list[Entry]],
    known_ids: set[str],
    first_sync: bool,
) -> list[Planned]:
    return _classify(sources, listings, known_ids, first_sync)[1]


def next_episode(db: Session, show_id: int, season: int) -> int:
    """The lowest episode number nothing in the season holds. A deleted episode holds none."""
    taken = {
        n
        for (n,) in db.query(ShowVideo.episode).filter(
            ShowVideo.show_id == show_id,
            ShowVideo.season == season,
            ShowVideo.episode.is_not(None),
            ShowVideo.state != ShowVideoState.DELETED,
        )
    }
    return next(n for n in range(1, len(taken) + 2) if n not in taken)


def _channels_oldest_first(
    videos: list[ShowVideo], sources: dict[int, ShowSource]
) -> list[ShowVideo]:
    """A channel lists newest first; its videos take the batch's slots in reverse so the oldest
    gets the first number. Playlist videos keep the listing order."""
    out = list(videos)
    for source_id, source in sources.items():
        if not _newest_first(source):
            continue
        slots = [i for i, v in enumerate(videos) if v.source_id == source_id]
        for slot, v in zip(slots, [videos[i] for i in reversed(slots)], strict=True):
            out[slot] = v
    return out


def unnumbered(show: Show, batch: list[ShowVideo]) -> list[ShowVideo]:
    """The videos of a batch that still need a number, in the order they take them."""
    todo = [v for v in batch if v.episode is None]
    if show.episode_order == "upload_date":
        return sorted(todo, key=lambda v: (v.upload_date is None, v.upload_date or ""))
    return _channels_oldest_first(todo, {s.id: s for s in show.sources})


def number(db: Session, show: Show, video: ShowVideo) -> None:
    source = next((s for s in show.sources if s.id == video.source_id), None)
    if source is None and not show.sources:
        raise ValueError("its source was removed, so its season is not known")
    source = source or show.sources[0]
    season = show_seasons.season_for(db, show, source, video, video.section or "videos")
    video.season = season
    video.episode = next_episode(db, show.id, season)
    db.flush()


def assign(db: Session, show: Show, batch: list[ShowVideo]) -> None:
    """Gives each video without a number its season and episode; numbers already given stay."""
    for v in unnumbered(show, batch):
        number(db, show, v)
