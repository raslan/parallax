"""Observatory's user data on the shared libraries: favorites, folder names and cover picks.

Keyed by the LibraryFolder id and the path relative to that folder (`normalize_rel` form), with no
foreign key to anything, so removing a folder keeps them and only `forget` deletes them.
"""

import contextlib
import logging
import os
import threading
import unicodedata
from collections.abc import Iterator
from datetime import datetime
from typing import cast

from sqlalchemy import CursorResult, and_, delete, func, or_, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app import observatory_db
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
from app.services.byte_hash import compute_byte_hash
from app.services.observatory_keys import InvalidRelPath, normalize_rel
from app.services.observatory_repath import follow_moves, rel_inside
from app.services.path_map import PathMap

logger = logging.getLogger(__name__)


def fingerprint(path: str) -> tuple[int, str] | None:
    """(size, partial hash) of the file, or None when it cannot be read."""
    try:
        size = os.path.getsize(path)
    except OSError:
        return None
    digest = compute_byte_hash(path)
    return None if digest is None else (size, digest)


def _forget_in(obs: Session, folder_id: int, key: str) -> None:
    stmt = update(ObsLibFavorite).where(
        ObsLibFavorite.folder_id == folder_id, ObsLibFavorite.byte_hash.is_not(None)
    )
    if key:
        path = ObsLibFavorite.rel_path
        # "0" sorts right after "/", so the range is exactly what is below the folder.
        stmt = stmt.where(or_(path == key, and_(path >= f"{key}/", path < f"{key}0")))
    obs.execute(stmt.values(size=None, byte_hash=None))


def forget_fingerprints(path: str) -> None:
    """Parallax deleted the file or folder at `path`: its stars stay as stubs that are never
    handed to a copy. Never raises."""
    if observatory_db.newer_schema:
        return
    try:
        parent, name = os.path.split(os.path.abspath(path))
        real = os.path.join(os.path.realpath(parent), name)
        with SessionLocal() as main:
            folders = main.execute(select(LibraryFolder.id, LibraryFolder.path)).all()
        with ObsSession() as obs:
            for folder_id, root in folders:
                if (key := rel_inside(real, os.path.realpath(root))) is not None:
                    _forget_in(obs, folder_id, key)
            obs.commit()
    except Exception:
        logger.exception("could not forget the fingerprint of a deleted favorite")


@contextlib.contextmanager
def letting_go(path: str) -> Iterator[None]:
    """Around a delete or move to Originals made by Parallax."""
    # Before, so no relink sees the file gone with a fingerprint; after, in case one was retaken.
    forget_fingerprints(path)
    try:
        yield
    finally:
        forget_fingerprints(path)


def set_favorite(
    db: Session, folder_id: int, rel_path: str, on: bool, path: str | None = None
) -> None:
    """Star or unstar a path of one folder. Idempotent both ways. `path` is the file on disk."""
    rel_path = normalize_rel(rel_path)
    found = fingerprint(path) if on and path else None
    row = db.get(ObsLibFavorite, (folder_id, rel_path))
    if on:
        if row is None:
            row = ObsLibFavorite(folder_id=folder_id, rel_path=rel_path)
            db.add(row)
        if found:
            row.size, row.byte_hash = found
    elif row is not None:
        db.delete(row)
    db.commit()


def _walk(root: str, rel: str) -> tuple[str | None, str]:
    """`locate` for a name the disk spells its own way, one folder at a time."""
    here = [root]
    for part in rel.split("/"):
        found: list[str] = []
        empty = False
        for folder in here:
            names = os.listdir(folder)
            empty = empty or not names
            found += [
                os.path.join(folder, n) for n in names if unicodedata.normalize("NFC", n) == part
            ]
        if not found:
            # An empty folder may be where a drive that is away is mounted.
            return None, "emptied" if empty else "gone"
        here = found
    # An entry that is no file may be a link to a drive that is away.
    return next((p for p in here if os.path.isfile(p)), None), ""


def locate(root: str, rel: str) -> tuple[str | None, str]:
    """Where a star's file is on disk (or None), and how it is missing: "gone", "emptied" (a
    folder on the way is empty), or "" when it is there or cannot be told."""
    for spelling in (rel, unicodedata.normalize("NFD", rel)):
        path = os.path.join(root, spelling)
        if os.path.isfile(path):
            return path, ""
    try:
        return _walk(root, rel)
    except OSError:
        return None, ""


def disk_path(root: str, rel: str) -> str | None:
    return locate(root, rel)[0]


def _fingerprint_folder(folder_id: int, root: str) -> int:
    stmt = select(ObsLibFavorite.rel_path, ObsLibFavorite.size, ObsLibFavorite.byte_hash).where(
        ObsLibFavorite.folder_id == folder_id
    )
    with ObsSession() as db:
        stars = db.execute(stmt).all()
    done = 0
    for rel, size, byte_hash in stars:
        path = disk_path(root, rel)
        if path is None:
            continue
        with contextlib.suppress(OSError):
            if byte_hash and os.path.getsize(path) == size:
                continue
        if (found := fingerprint(path)) is None:
            continue
        stmt = (
            update(ObsLibFavorite)
            .where(
                ObsLibFavorite.folder_id == folder_id,
                ObsLibFavorite.rel_path == rel,
                ObsLibFavorite.size.is_(size),
                ObsLibFavorite.byte_hash.is_(byte_hash),
            )
            .values(size=found[0], byte_hash=found[1])
        )
        with ObsSession() as db:
            done += cast(CursorResult, db.execute(stmt)).rowcount
            db.commit()
    return done


def fingerprint_favorites(folder_id: int | None = None) -> int:
    """Hash the stars that have no fingerprint or whose file changed size; returns how many.
    A star whose file is gone keeps what it has. Never raises."""
    if observatory_db.newer_schema:
        return 0
    done = 0
    try:
        stmt = select(LibraryFolder.id, LibraryFolder.path)
        if folder_id is not None:
            stmt = stmt.where(LibraryFolder.id == folder_id)
        with SessionLocal() as main:
            folders = main.execute(stmt).all()
    except Exception:
        logger.exception("could not fingerprint favorites")
        return 0
    for found_id, root in folders:
        try:
            done += _fingerprint_folder(found_id, root)
        except Exception:
            logger.exception("could not fingerprint the favorites of folder %s", found_id)
    return done


def start_fingerprinting() -> None:
    threading.Thread(
        target=fingerprint_favorites, daemon=True, name="favorite-fingerprints"
    ).start()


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
    follow_moves(PathMap(files={old_path: new_path}))


def _rel(path: str) -> str | None:
    try:
        return normalize_rel(path)
    except InvalidRelPath:
        return None


def starred(main: Session, obs: Session, paths: list[str]) -> list[str]:
    """Which of these absolute paths are starred, in the order given."""
    found: set[str] = set()
    live = select(LibraryFolder.id, LibraryFolder.path).where(LibraryFolder.removed_at.is_(None))
    for folder_id, root in main.execute(live).all():
        stars = {rel for rel, _ in favorites(obs, folder_id)}
        prefix = root.rstrip("/") + "/"
        found.update(p for p in paths if p.startswith(prefix) and _rel(p[len(prefix) :]) in stars)
    return [p for p in paths if p in found]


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
