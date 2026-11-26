"""Observatory's user data: favorites, folder names and covers.

All keyed by relative path. A favorite whose file has no index row (or a missing one) is still
returned, flagged `missing`, so a rescan never loses what the user starred.
"""

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.observatory import ObsEntry, ObsFavorite, ObsFolderAlias, ObsFolderCover


@dataclass
class FavoriteRow:
    rel_path: str
    created_at: datetime
    missing: bool
    entry: ObsEntry | None = None


def set_favorite(db: Session, rel_path: str, on: bool) -> None:
    """Star or unstar a path. Idempotent both ways."""
    row = db.get(ObsFavorite, rel_path)
    if on and row is None:
        db.add(ObsFavorite(rel_path=rel_path))
    elif not on and row is not None:
        db.delete(row)
    db.commit()


def list_favorites(db: Session, kind: str | None = None) -> list[FavoriteRow]:
    """Newest first. With `kind`, only favorites whose entry has that kind (no entry, no match)."""
    stmt = (
        select(ObsFavorite, ObsEntry)
        .outerjoin(ObsEntry, ObsEntry.rel_path == ObsFavorite.rel_path)
        .order_by(ObsFavorite.created_at.desc(), ObsFavorite.rel_path)
    )
    if kind is not None:
        stmt = stmt.where(ObsEntry.kind == kind)
    return [
        FavoriteRow(
            rel_path=fav.rel_path,
            created_at=fav.created_at,
            missing=entry is None or entry.missing,
            entry=entry,
        )
        for fav, entry in db.execute(stmt).all()
    ]


def set_alias(db: Session, folder: str, name: str | None) -> None:
    """Set a folder's display name. None, empty or blank clears it; else stored as given."""
    row = db.get(ObsFolderAlias, folder)
    if name is None or not name.strip():
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(ObsFolderAlias(folder=folder, name=name))
    else:
        row.name = name
    db.commit()


def set_cover(db: Session, folder: str, rel_path: str | None, color: str | None) -> None:
    """Set a folder's cover and colour. Both None removes the row."""
    row = db.get(ObsFolderCover, folder)
    if rel_path is None and color is None:
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(ObsFolderCover(folder=folder, cover_rel_path=rel_path, color=color))
    else:
        row.cover_rel_path = rel_path
        row.color = color
    db.commit()
