"""Rewrite Observatory's keys after a folder or file moved on disk."""

import logging
import os
import unicodedata
from collections.abc import Mapping, Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session, defer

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


def rel_inside(path: str, root: str) -> str | None:
    """`path` as a key of the library folder at `root`, or None when it is not inside."""
    path = unicodedata.normalize("NFC", path)
    top = unicodedata.normalize("NFC", root).rstrip("/")
    if path != top and not path.startswith(f"{top}/"):
        return None
    try:
        return normalize_rel(path[len(top) :])
    except InvalidRelPath:
        return None


def _moved_key(rel: str, root: str, new_root: str, moves: PathMap) -> str:
    """`rel` after the move; unchanged when unaffected or when it left the library folder."""
    new = moves.apply(_full(root, rel))
    moved = None if new is None else rel_inside(new, new_root)
    return rel if moved is None else moved


def _repath_table(
    obs: Session, model: type, column: str, folder_id: int, root: str, moves: PathMap
) -> None:
    folder_moves = moves.for_folders
    new_root = folder_moves.apply(root) or root
    key_moves = folder_moves if column == "folder" else moves
    query = obs.query(model).filter(model.folder_id == folder_id)
    if model is ObsLibPeaks:
        query = query.options(defer(ObsLibPeaks.buckets))
    rows = query.all()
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


def _file_at(root: str, rel: str) -> str | None:
    paths = (os.path.join(root, s) for s in (rel, unicodedata.normalize("NFD", rel)))
    return next((p for p in paths if os.path.isfile(p)), None)


def _is_its_file(star: ObsLibFavorite, path: str) -> bool:
    if star.byte_hash is None:
        return False
    return (os.path.getsize(path), compute_byte_hash(path)) == (star.size, star.byte_hash)


def drop_stubs(obs: Session, folders: Sequence[tuple[int, str]], moves: PathMap) -> None:
    """Drop a star with no file of its own where an unstarred file has just arrived, so it does
    not pass to that file. Call after the disk move and before the stars are re-keyed."""
    back = moves.inverted()
    stars = []
    for folder_id, root in folders:
        query = obs.query(ObsLibFavorite).filter(ObsLibFavorite.folder_id == folder_id)
        stars += [(row, root) for row in query]
    starred = {unicodedata.normalize("NFC", _full(root, row.rel_path)) for row, root in stars}
    for row, root in stars:
        source = back.apply(_full(root, row.rel_path))
        if source is None or unicodedata.normalize("NFC", source) in starred:
            continue
        path = _file_at(root, row.rel_path)
        if path and not _is_its_file(row, path):
            obs.delete(row)
    obs.flush()


def repath_observatory(obs: Session, folders: Sequence[tuple[int, str]], moves: PathMap) -> None:
    """Move favorites, names, covers, colours and waveforms; flushes, no commit, safe to rerun.
    `folders` are the library folders' (id, path) as they were BEFORE the move."""
    for folder_id, root in folders:
        for model, column in _TABLES:
            _repath_table(obs, model, column, folder_id, root, moves)
    obs.flush()


def _transfer(
    obs: Session, row, column: str, to: tuple[int, str, str], old_root: str, moves: PathMap
) -> None:
    """Give a row to another library folder, `to` = (its id, its path, the row's key there)."""
    folder_id, root, key = to
    if isinstance(row, ObsLibColor):
        obs.delete(row)  # derived: worked out again when asked for
        return
    if stale := obs.get(type(row), (folder_id, key)):
        if isinstance(row, ObsLibFavorite):
            row.created_at = min(row.created_at, stale.created_at)
        obs.delete(stale)
        obs.flush()
    if isinstance(row, ObsLibCover) and row.cover_rel_path:
        new = moves.apply(_full(old_root, row.cover_rel_path))
        row.cover_rel_path = None if new is None else rel_inside(new, root)
    row.folder_id = folder_id
    setattr(row, column, key)


def _hand_over(obs: Session, folders: Sequence[tuple[int, str]], moves: PathMap) -> None:
    """What left its library folder for another one goes to that one, the deepest if nested."""
    # A library folder that moved itself is not a destination: its stored path is the old one.
    still = [f for f in folders if moves.for_folders.apply(f[1]) is None]
    still.sort(key=lambda f: len(f[1]), reverse=True)
    for folder_id, root in folders:
        own = moves.for_folders.apply(root) or root
        for model, column in _TABLES:
            key_moves = moves.for_folders if column == "folder" else moves
            stmt = select(getattr(model, column)).where(model.folder_id == folder_id)
            for key in obs.scalars(stmt).all():
                new = key_moves.apply(_full(root, key))
                if new is None or rel_inside(new, own) is not None:
                    continue
                for dest_id, dest in still:
                    if (rel := rel_inside(new, dest)) is not None:
                        row = obs.get(model, (folder_id, key))
                        _transfer(obs, row, column, (dest_id, dest, rel), root, moves)
                        break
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
            drop_stubs(obs, folders, moves)
            _hand_over(obs, folders, moves)
            repath_observatory(obs, folders, moves)
            obs.commit()
    except Exception:
        logger.exception("could not move Observatory data after a rename")
