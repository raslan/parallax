"""What turning a source's Shorts or live setting on or off would mean for its show."""

import logging
from dataclasses import dataclass, field
from typing import Literal

from sqlalchemy.orm import Session

from app.models.show import ShowSource, ShowVideo, ShowVideoState
from app.services import show_health, show_listing, show_records

logger = logging.getLogger(__name__)

Section = Literal["shorts", "live"]


@dataclass
class SectionChange:
    direction: Literal["on", "off"]
    supported: bool = True
    count: int | None = None
    held: int = 0
    episode_ids: list[int] = field(default_factory=list)


@dataclass
class Plan:
    source: ShowSource
    known: set[str]
    changes: dict[Section, SectionChange]


def prepare(db: Session, source: ShowSource, wanted: dict[Section, bool | None]) -> Plan:
    """Reads everything from the database, so the listing can run with no session open."""
    flags: dict[Section, bool] = {"shorts": source.include_shorts, "live": source.include_live}
    changes: dict[Section, SectionChange] = {}
    on: list[Section] = [s for s, w in wanted.items() if w is True and not flags[s]]
    off: list[Section] = [s for s, w in wanted.items() if w is False and flags[s]]
    for section in off:
        changes[section] = _off(db, source, section)
    for section in on:
        changes[section] = SectionChange("on", supported=show_listing.has_sections(source.url))
    known = {
        vid
        for (vid,) in db.query(ShowVideo.video_id).filter(
            ShowVideo.show_id == source.show_id, ShowVideo.state != ShowVideoState.FAILED
        )
    }
    copy = ShowSource(
        id=source.id,
        show_id=source.show_id,
        position=source.position,
        url=source.url,
        kind=source.kind,
        first_sync_mode=source.first_sync_mode,
        first_sync_value=source.first_sync_value,
        first_synced_at=source.first_synced_at,
    )
    return Plan(copy, known, changes)


def _off(db: Session, source: ShowSource, section: Section) -> SectionChange:
    videos = [v for v in show_health.source_videos(db, source) if v.section == section]
    shown = [v for v in videos if v.state in (ShowVideoState.FILED, ShowVideoState.MISSING)]
    held = sum(1 for v in videos if v.state == ShowVideoState.HELD)
    return SectionChange("off", count=len(shown), held=held, episode_ids=[v.id for v in shown])


def finish(plan: Plan) -> dict[Section, SectionChange]:
    """Counts the videos a sync would fetch for each section turned on. Slow: it lists the site."""
    for section, change in plan.changes.items():
        if change.direction != "on":
            continue
        if not change.supported:
            change.count = 0
            continue
        try:
            entries = show_listing.list_section(plan.source.url, section)
        except show_listing.ListingError as e:
            logger.warning("source %s: could not count %s: %s", plan.source.id, section, e)
            continue
        fresh = show_records.plan_new([plan.source], {plan.source.id: entries}, plan.known, True)
        change.count = len(fresh)
    return plan.changes
