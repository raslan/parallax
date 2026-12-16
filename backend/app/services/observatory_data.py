"""Observatory's user data on the shared libraries: favorites, folder names and cover picks.

Keyed by the LibraryFolder id and the path relative to that folder (`normalize_rel` form), with no
foreign key to anything, so removing a folder keeps them and only `forget` deletes them.
"""

import logging
import os
from datetime import datetime

from sqlalchemy import delete, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.library_folder import LibraryFolder
from app.models.observatory import (
    ObsLibAlias,
    ObsLibColor,
    ObsLibCover,
    ObsLibFavorite,
    ObsLibPeaks,
)
from app.observatory_db import ObsSession
from app.services.observatory_keys import InvalidRelPath, normalize_rel

logger = logging.getLogger(__name__)


def set_favorite(db: Session, folder_id: int, rel_path: str, on: bool) -> None:
    """Star or unstar a path of one folder. Idempotent both ways."""
    rel_path = normalize_rel(rel_path)
    row = db.get(ObsLibFavorite, (folder_id, rel_path))
    if on and row is None:
        db.add(ObsLibFavorite(folder_id=folder_id, rel_path=rel_path))
    elif not on and row is not None:
        db.delete(row)
    db.commit()


def favorites(db: Session, folder_id: int) -> list[tuple[str, datetime]]:
    """One folder's favorites as (path, when starred), newest first."""
    stmt = (
        select(ObsLibFavorite.rel_path, ObsLibFavorite.created_at)
        .where(ObsLibFavorite.folder_id == folder_id)
        .order_by(ObsLibFavorite.created_at.desc(), ObsLibFavorite.rel_path)
    )
    return [(rel, at) for rel, at in db.execute(stmt).all()]


def set_alias(db: Session, folder_id: int, folder: str, name: str | None) -> None:
    """Set a folder's display name. None, empty or blank clears it."""
    folder = normalize_rel(folder)
    row = db.get(ObsLibAlias, (folder_id, folder))
    if name is None or not name.strip():
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(ObsLibAlias(folder_id=folder_id, folder=folder, name=name.strip()))
    else:
        row.name = name.strip()
    db.commit()


def aliases(db: Session, folder_id: int) -> dict[str, str]:
    stmt = select(ObsLibAlias.folder, ObsLibAlias.name).where(ObsLibAlias.folder_id == folder_id)
    return {folder: name for folder, name in db.execute(stmt).all()}


def set_cover(
    db: Session, folder_id: int, folder: str, rel_path: str | None, color: str | None
) -> None:
    """Set a folder's cover pick and its colour. Both None removes the pick."""
    folder = normalize_rel(folder)
    rel_path = None if rel_path is None else normalize_rel(rel_path)
    row = db.get(ObsLibCover, (folder_id, folder))
    if rel_path is None and color is None:
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(
            ObsLibCover(folder_id=folder_id, folder=folder, cover_rel_path=rel_path, color=color)
        )
    else:
        row.cover_rel_path = rel_path
        row.color = color
    db.commit()


def covers(db: Session, folder_id: int) -> dict[str, tuple[str | None, str | None]]:
    stmt = select(ObsLibCover.folder, ObsLibCover.cover_rel_path, ObsLibCover.color).where(
        ObsLibCover.folder_id == folder_id
    )
    return {folder: (path, color) for folder, path, color in db.execute(stmt).all()}


def kept_counts(db: Session) -> dict[int, tuple[int, int]]:
    """Per folder id, how many favorites and names (folder names) are stored."""
    found: dict[int, list[int]] = {}
    for table, column in ((ObsLibFavorite, 0), (ObsLibAlias, 1)):
        stmt = select(table.folder_id, func.count()).group_by(table.folder_id)
        for folder_id, n in db.execute(stmt).all():
            found.setdefault(folder_id, [0, 0])[column] = n
    return {k: (v[0], v[1]) for k, v in found.items()}


def forget(folder_id: int) -> None:
    """Delete everything kept for a folder. Never raises: a failure must not undo a removal."""
    try:
        with ObsSession() as db:
            for table in (ObsLibFavorite, ObsLibAlias, ObsLibCover):
                db.execute(delete(table).where(table.folder_id == folder_id))
            db.commit()
    except SQLAlchemyError:
        logger.warning("could not forget Observatory data of folder %s", folder_id, exc_info=True)


def follow_rename(old_path: str, new_path: str) -> None:
    """Move a file's star to its new name after Parallax renamed it on disk. Never raises."""
    old, new = (
        os.path.join(os.path.realpath(os.path.dirname(p)), os.path.basename(p))
        for p in (old_path, new_path)
    )
    try:
        with SessionLocal() as main:
            folders = main.execute(select(LibraryFolder.id, LibraryFolder.path)).all()
        with ObsSession() as db:
            for folder_id, root in folders:
                prefix = os.path.realpath(root).rstrip("/") + "/"
                if not (old.startswith(prefix) and new.startswith(prefix)):
                    continue
                old_rel, new_rel = (normalize_rel(p[len(prefix) :]) for p in (old, new))
                star = db.get(ObsLibFavorite, (folder_id, old_rel))
                if star is None:
                    continue
                if db.get(ObsLibFavorite, (folder_id, new_rel)) is None:
                    db.add(
                        ObsLibFavorite(
                            folder_id=folder_id, rel_path=new_rel, created_at=star.created_at
                        )
                    )
                db.delete(star)
            db.commit()
    except (SQLAlchemyError, InvalidRelPath, OSError):
        logger.warning("could not move a favorite to a renamed file", exc_info=True)


def drop_derived(folder_id: int) -> None:
    """Delete what is rebuilt on demand for a folder (waveforms, cover colours, cached previews)."""
    from app.services.observatory_cache import remove_library_cache

    try:
        with ObsSession() as db:
            for table in (ObsLibPeaks, ObsLibColor):
                db.execute(delete(table).where(table.folder_id == folder_id))
            db.commit()
    except SQLAlchemyError:
        logger.warning("could not drop Observatory data of folder %s", folder_id, exc_info=True)
    remove_library_cache(folder_id)


def drop_peaks(path: str) -> None:
    """Delete the waveform stored for a file (its length was put right, so it is drawn again)."""
    try:
        with SessionLocal() as main:
            folders = main.execute(select(LibraryFolder.id, LibraryFolder.path)).all()
        with ObsSession() as db:
            for folder_id, root in folders:
                prefix = root.rstrip("/") + "/"
                if path.startswith(prefix):
                    rel = normalize_rel(path[len(prefix) :])
                    db.execute(
                        delete(ObsLibPeaks).where(
                            ObsLibPeaks.folder_id == folder_id, ObsLibPeaks.rel_path == rel
                        )
                    )
            db.commit()
    except (SQLAlchemyError, InvalidRelPath):
        logger.warning("could not drop a waveform", exc_info=True)
