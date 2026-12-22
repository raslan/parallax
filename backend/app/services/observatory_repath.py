"""Rewrite Observatory's keys after a folder or file moved on disk."""

import unicodedata
from collections.abc import Sequence

from sqlalchemy.orm import Session

from app.models.observatory import (
    ObsLibAlias,
    ObsLibColor,
    ObsLibCover,
    ObsLibFavorite,
    ObsLibPeaks,
)
from app.services.folder_paths import PathMap
from app.services.observatory_keys import InvalidRelPath, normalize_rel

# Each table's key column; a `folder` key names a directory, a `rel_path` key a file.
_TABLES: tuple[tuple[type, str], ...] = (
    (ObsLibFavorite, "rel_path"),
    (ObsLibAlias, "folder"),
    (ObsLibCover, "folder"),
    (ObsLibColor, "folder"),
    (ObsLibPeaks, "rel_path"),
)


def _moved_key(rel: str, root: str, new_root: str, moves: PathMap) -> str:
    """`rel` after the move; unchanged when unaffected or when it left the library folder."""
    new = moves.apply(f"{root.rstrip('/')}/{rel}" if rel else root)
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
    for row, new in moving.items():
        if kept := taken.get(new):
            if model is ObsLibFavorite:
                kept.created_at = min(kept.created_at, row.created_at)
            obs.delete(row)
        else:
            setattr(row, column, new)
            taken[new] = row


def repath_observatory(obs: Session, folders: Sequence[tuple[int, str]], moves: PathMap) -> None:
    """Move favorites, names, covers, colours and waveforms; flushes, no commit, safe to rerun.
    `folders` are the library folders' (id, path) as they were BEFORE the move."""
    for folder_id, root in folders:
        for model, column in _TABLES:
            _repath_table(obs, model, column, folder_id, root, moves)
    obs.flush()
