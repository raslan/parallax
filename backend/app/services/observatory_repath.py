"""Rewrite Observatory's keys after a folder or file moved on disk."""

import logging
import os
import unicodedata
from collections.abc import Mapping, Sequence

from sqlalchemy import select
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
from app.services.observatory_keys import InvalidRelPath, normalize_rel
from app.services.path_map import PathMap

logger = logging.getLogger(__name__)

# Each table's key column; a `folder` key names a directory, a `rel_path` key a file.
_TABLES: tuple[tuple[type, str], ...] = (
    (ObsLibFavorite, "rel_path"),
    (ObsLibAlias, "folder"),
    (ObsLibCover, "folder"),
    (ObsLibColor, "folder"),
    (ObsLibPeaks, "rel_path"),
)


def _full(root: str, rel: str) -> str:
    return f"{root.rstrip('/')}/{rel}" if rel else root


def _replaces(full: str, moves: PathMap) -> bool:
    """Whether a moving folder key beats the row already at its target. Only a merge into a
    directory that already existed lets that row win."""
    target = moves.for_folders.apply(full)
    if target is None or target == moves.apply(full):
        return True
    wanted = f"{unicodedata.normalize('NFC', target)}/"
    return any(wanted.startswith(f"{unicodedata.normalize('NFC', d)}/") for d in moves.fresh)


def _moved_key(rel: str, root: str, new_root: str, moves: PathMap) -> str:
    """`rel` after the move; unchanged when unaffected or when it left the library folder."""
    new = moves.apply(_full(root, rel))
    if new is None:
        return rel
    new = unicodedata.normalize("NFC", new)
    top = unicodedata.normalize("NFC", new_root).rstrip("/")
    if new != top and not new.startswith(f"{top}/"):
        return rel
    try:
        return normalize_rel(new[len(top) :])
    except InvalidRelPath:
        return rel


def _repath_table(
    obs: Session, model: type, column: str, folder_id: int, root: str, moves: PathMap
) -> None:
    folder_moves = moves.for_folders
    new_root = folder_moves.apply(root) or root
    key_moves = folder_moves if column == "folder" else moves
    rows = obs.query(model).filter(model.folder_id == folder_id).all()
    moving = {}
    for row in rows:
        if cover := getattr(row, "cover_rel_path", None):
            row.cover_rel_path = _moved_key(cover, root, new_root, moves)
        old = getattr(row, column)
        if (new := _moved_key(old, root, new_root, key_moves)) != old:
            moving[row] = new
    taken = {getattr(row, column): row for row in rows if row not in moving}
    winners = {}
    for row, new in moving.items():
        kept = winners.get(new) or taken.get(new)
        if kept is None:
            winners[new] = row
            continue
        old = getattr(row, column)
        wins = new not in winners and (column != "folder" or _replaces(_full(root, old), moves))
        winner, loser = (row, kept) if wins else (kept, row)
        if model is ObsLibFavorite:
            winner.created_at = min(winner.created_at, loser.created_at)
        obs.delete(loser)
        if wins:
            winners[new] = row
    # The unit of work would run the re-keys before these deletes and hit UNIQUE.
    obs.flush()
    for new, row in winners.items():
        setattr(row, column, new)


def repath_observatory(obs: Session, folders: Sequence[tuple[int, str]], moves: PathMap) -> None:
    """Move favorites, names, covers, colours and waveforms; flushes, no commit, safe to rerun.
    `folders` are the library folders' (id, path) as they were BEFORE the move."""
    for folder_id, root in folders:
        for model, column in _TABLES:
            _repath_table(obs, model, column, folder_id, root, moves)
    obs.flush()


def _resolved(entries: Mapping[str, str]) -> dict[str, str]:
    def real(path: str) -> str:
        parent, name = os.path.split(os.path.abspath(path))
        return os.path.join(os.path.realpath(parent), name)

    return {real(old): real(new) for old, new in entries.items()}


def follow_moves(moves: PathMap) -> None:
    """Move favorites, names and covers after Parallax moved files on disk. Never raises."""
    if observatory_db.newer_schema:
        return
    try:
        moves = PathMap(dirs=_resolved(moves.dirs), files=_resolved(moves.files))
        with SessionLocal() as main:
            found = main.execute(select(LibraryFolder.id, LibraryFolder.path)).all()
        folders = [(folder_id, os.path.realpath(path)) for folder_id, path in found]
        with ObsSession() as obs:
            repath_observatory(obs, folders, moves)
            obs.commit()
    except Exception:
        logger.exception("could not move Observatory data after a rename")
