import os

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.show_lookup import find_show, find_source
from app.database import get_db
from app.services import show_health, show_renumber, show_source_change, show_sync
from app.show_schemas import (
    ShowSectionChange,
    ShowSourceChangePreview,
    ShowSourceRemovalPreview,
    ShowSourceRenumberPreview,
)

router = APIRouter(prefix="/shows", tags=["shows"])


@router.get(
    "/{show_id}/sources/{source_id}/renumber-preview",
    summary="Count what giving a source's season a new number would rename",
)
def source_renumber_preview(
    show_id: int,
    source_id: int,
    season_number: int = Query(ge=1, le=999),
    db: Session = Depends(get_db),
) -> ShowSourceRenumberPreview:
    """Read-only, like the change preview: the videos and files a season renumber would rename,
    or the reason it would be refused (a number in use, a running sync or move, a missing file).
    A refusal comes back in the body, not as an error. Nothing is saved."""
    show = find_show(db, show_id)
    source = find_source(show, source_id)
    found = show_renumber.preview(db, show, source, season_number)
    if show_sync.sync_active(show_id):
        found.refusal = "This show is syncing. Stop the sync first."
    return ShowSourceRenumberPreview(**vars(found))


@router.get(
    "/{show_id}/sources/{source_id}/removal-preview",
    summary="Count what removing a source with its videos would delete",
)
def source_removal_preview(
    show_id: int, source_id: int, db: Session = Depends(get_db)
) -> ShowSourceRemovalPreview:
    show = find_show(db, show_id)
    videos = show_health.source_videos(db, find_source(show, source_id))
    files = sum(1 for v in videos if v.path and os.path.isfile(v.path))
    return ShowSourceRemovalPreview(videos=len(videos), files=files)


@router.get(
    "/{show_id}/sources/{source_id}/change-preview",
    summary="Count what turning Shorts or live streams on or off would do",
)
def source_change_preview(
    show_id: int,
    source_id: int,
    include_shorts: bool | None = None,
    include_live: bool | None = None,
    db: Session = Depends(get_db),
) -> ShowSourceChangePreview:
    """Read-only. Turning a kind on lists the source, which takes a moment, and counts the
    videos the next sync would fetch; turning it off counts the videos of that kind already in the
    show. A value equal to the source's current one is no change. Nothing is saved."""
    source = find_source(find_show(db, show_id), source_id)
    plan = show_source_change.prepare(db, source, {"shorts": include_shorts, "live": include_live})
    db.close()
    found = show_source_change.finish(plan)
    return ShowSourceChangePreview(
        shorts=_section_out(found.get("shorts")), live=_section_out(found.get("live"))
    )


def _section_out(change: show_source_change.SectionChange | None) -> ShowSectionChange | None:
    return ShowSectionChange(**vars(change)) if change else None
