"""Observatory's user data: favorites, folder names and covers.

All keyed by root id and relative path (two roots never share a favorite, name or cover), with
no foreign key to the root, so no deletion of a root can cascade into them. A favorite whose file
has no index row (or a missing one) is still returned, flagged `missing`, so a rescan never
loses what the user starred.

Key convention: every key goes through `normalize_rel` (NFC, no leading or trailing slash, ""
for the root). The scanner must write `obs_entry` paths the same way so keys match.
"""

import logging
import os
import unicodedata
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from app.models.observatory import (
    ObsEntry,
    ObsFavorite,
    ObsFolderAlias,
    ObsFolderCover,
    ObsRoot,
)
from app.observatory_db import ObsSession

logger = logging.getLogger(__name__)

MAX_REL_LENGTH = 4096


class InvalidRelPath(ValueError):
    """A relative path that is not a clean POSIX path under the root (routes map it to 400)."""


def normalize_rel(path: str) -> str:
    """The one key form: NFC, "/" separators trimmed at both ends, "" for the root.

    Raises InvalidRelPath for a "." or ".." segment, an empty middle segment (`a//b`), a
    backslash, a control character (below 0x20, NUL included) or more than 4096 characters,
    so a key can never point outside the root or be written two ways.
    """
    rel = unicodedata.normalize("NFC", path).strip("/")
    if len(rel) > MAX_REL_LENGTH:
        raise InvalidRelPath("relative path is too long")
    if "\\" in rel or any(ord(c) < 0x20 for c in rel):
        raise InvalidRelPath("relative path has a backslash or control character")
    if rel and any(seg in ("", ".", "..") for seg in rel.split("/")):
        raise InvalidRelPath("relative path has an empty, '.' or '..' segment")
    return rel


@dataclass
class FavoriteRow:
    rel_path: str
    created_at: datetime
    missing: bool
    entry: ObsEntry | None = None


def set_favorite(db: Session, root_id: int, rel_path: str, on: bool) -> None:
    """Star or unstar a path in one root. Idempotent both ways."""
    rel_path = normalize_rel(rel_path)
    row = db.get(ObsFavorite, (root_id, rel_path))
    if on and row is None:
        db.add(ObsFavorite(root_id=root_id, rel_path=rel_path))
    elif not on and row is not None:
        db.delete(row)
    db.commit()


def follow_rename(old_path: str, new_path: str) -> None:
    """Move a file's stars to its new name, after Parallax renamed it on disk. Never raises."""
    old, new = (
        os.path.join(os.path.realpath(os.path.dirname(p)), os.path.basename(p))
        for p in (old_path, new_path)
    )
    try:
        with ObsSession() as db:
            for root_id, root in db.execute(select(ObsRoot.id, ObsRoot.path)).all():
                prefix = root.rstrip("/") + "/"
                if not (old.startswith(prefix) and new.startswith(prefix)):
                    continue
                old_rel, new_rel = (normalize_rel(p[len(prefix) :]) for p in (old, new))
                star = db.get(ObsFavorite, (root_id, old_rel))
                if star is None:
                    continue
                if db.get(ObsFavorite, (root_id, new_rel)) is None:
                    db.add(
                        ObsFavorite(root_id=root_id, rel_path=new_rel, created_at=star.created_at)
                    )
                db.delete(star)
            db.commit()
    except Exception:  # noqa: BLE001 - a star must never fail the job that renamed the file
        logger.warning("could not move a favorite to a renamed file", exc_info=True)


def list_favorites(db: Session, root_id: int, kind: str | None = None) -> list[FavoriteRow]:
    """One root's favorites, newest first. With `kind`, only those whose entry has that kind
    (no entry, no match)."""
    stmt = (
        select(ObsFavorite, ObsEntry)
        .outerjoin(
            ObsEntry,
            and_(
                ObsEntry.root_id == ObsFavorite.root_id,
                ObsEntry.rel_path == ObsFavorite.rel_path,
            ),
        )
        .where(ObsFavorite.root_id == root_id)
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


def set_alias(db: Session, root_id: int, folder: str, name: str | None) -> None:
    """Set a folder's display name. None, empty or blank clears it; else stored as given."""
    folder = normalize_rel(folder)
    row = db.get(ObsFolderAlias, (root_id, folder))
    if name is None or not name.strip():
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(ObsFolderAlias(root_id=root_id, folder=folder, name=name))
    else:
        row.name = name
    db.commit()


def set_cover(
    db: Session, root_id: int, folder: str, rel_path: str | None, color: str | None
) -> None:
    """Set a folder's cover and colour. Both None removes the row."""
    folder = normalize_rel(folder)
    rel_path = None if rel_path is None else normalize_rel(rel_path)
    row = db.get(ObsFolderCover, (root_id, folder))
    if rel_path is None and color is None:
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(ObsFolderCover(root_id=root_id, folder=folder, cover_rel_path=rel_path, color=color))
    else:
        row.cover_rel_path = rel_path
        row.color = color
    db.commit()
