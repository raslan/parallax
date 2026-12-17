from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.show import Show, ShowSource


def find_show(db: Session, show_id: int) -> Show:
    show = db.get(Show, show_id)
    if show is None:
        raise HTTPException(404, "Show not found")
    return show


def find_source(show: Show, source_id: int) -> ShowSource:
    source = next((s for s in show.sources if s.id == source_id), None)
    if source is None:
        raise HTTPException(404, "Source not found")
    return source
