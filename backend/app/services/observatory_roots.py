"""Observatory's roots: the media folders it browses, one `obs_root` row each.

A root's path is always a realpath, and no root may equal, sit inside or contain another, or the
same files would be indexed twice. Everything else in Observatory is scoped by a root's id.
"""

import os
from dataclasses import dataclass

from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.observatory import (
    ObsEntry,
    ObsFavorite,
    ObsFolderAlias,
    ObsFolderColor,
    ObsFolderCover,
    ObsPeaks,
    ObsRoot,
)
from app.services.common import now

NO_ROOT = 0  # scope id used when no root exists yet: nothing is ever stored under it


class CatalogueError(Exception):
    """A refusal with a plain-English message; `status` is the HTTP status it maps to and
    `code` (when set) lets a client tell two refusals with one status apart."""

    status = 400
    code: str | None = None


class UnknownRoot(CatalogueError):
    status = 404


class RootExists(CatalogueError):
    status = 409
    code = "root_exists"


class RootOverlaps(CatalogueError):
    status = 409
    code = "root_overlaps"


class FolderGone(CatalogueError):
    status = 409
    code = "folder_gone"


class LibraryRemoving(CatalogueError):
    status = 409
    code = "library_removing"


class NotRemoved(CatalogueError):
    status = 409
    code = "not_removed"


@dataclass
class RemovedRoot:
    """A removed library whose favorites and names were kept."""

    id: int
    path: str
    name: str
    favorites: int
    names: int


def list_roots(db: Session, include_removed: bool = False) -> list[ObsRoot]:
    query = select(ObsRoot).order_by(ObsRoot.position, ObsRoot.id)
    if not include_removed:
        query = query.where(ObsRoot.removed_at.is_(None))
    return list(db.scalars(query))


def find_root(db: Session, root_id: int | None) -> ObsRoot | None:
    """The live root with this id, or the first by position when `root_id` is None (None again
    when no root exists yet). An id that is not a live root (a removed one included) is
    `UnknownRoot`."""
    if root_id is None:
        return db.scalars(
            select(ObsRoot)
            .where(ObsRoot.removed_at.is_(None))
            .order_by(ObsRoot.position, ObsRoot.id)
            .limit(1)
        ).first()
    root = db.get(ObsRoot, root_id)
    if root is None or root.removed_at is not None:
        raise UnknownRoot("Unknown folder")
    return root


def scope_id(db: Session, root_id: int | None) -> int:
    """The id the catalogue and user-data services are scoped by."""
    root = find_root(db, root_id)
    return root.id if root is not None else NO_ROOT


def _inside(path: str, parent: str) -> bool:
    return path == parent or path.startswith(parent.rstrip(os.sep) + os.sep)


def check_free(db: Session, path: str, ignore_id: int | None = None) -> None:
    """Refuse a realpath that is, contains or sits inside another root."""
    for other in list_roots(db):  # a removed root holds no files, so it never blocks a folder
        if other.id == ignore_id:
            continue
        if path == other.path:
            raise RootExists("That folder is already added")
        if _inside(path, other.path) or _inside(other.path, path):
            raise RootOverlaps(
                "That folder overlaps one that is already added "
                f"({other.path}), so its files would be listed twice"
            )


def add_root(db: Session, path: str, name: str | None = None) -> ObsRoot:
    """Add a root (the caller validated the folder). `name` defaults to the folder's name."""
    real = os.path.realpath(path)
    check_free(db, real)
    removed = db.scalar(
        select(ObsRoot).where(ObsRoot.path == real, ObsRoot.removed_at.is_not(None))
    )
    if removed is not None:  # the same folder again: its kept favorites and names come back
        removed.removed_at = None
        removed.audio_start = None
        if (name or "").strip():
            removed.name = name.strip()
        db.commit()
        return removed
    top = db.scalar(select(func.max(ObsRoot.position)))
    root = ObsRoot(
        path=real,
        name=(name or "").strip() or os.path.basename(real) or real,
        position=0 if top is None else top + 1,
    )
    db.add(root)
    try:
        db.commit()
    except IntegrityError:  # a concurrent add of the same path
        db.rollback()
        raise RootExists("That folder is already added") from None
    return root


def reset_catalogue(db: Session, root_id: int, new_path: str | None = None) -> None:
    """Forget one root's derived index (entries, peaks, last scan), optionally pointing the root
    at `new_path` (stored as its realpath). Other roots are untouched.

    Favorites, folder names and covers are yours and are never deleted here; deciding what to
    do with them is the caller's, with the owner's confirmation.
    """
    root = db.get(ObsRoot, root_id)
    if root is None:
        raise UnknownRoot("Unknown folder")
    real = os.path.realpath(new_path) if new_path is not None else None
    if real is not None:
        check_free(db, real, ignore_id=root_id)
    db.execute(delete(ObsEntry).where(ObsEntry.root_id == root_id))
    db.execute(delete(ObsPeaks).where(ObsPeaks.root_id == root_id))
    db.execute(delete(ObsFolderColor).where(ObsFolderColor.root_id == root_id))
    root.last_scan_at = None
    root.last_scan_status = None
    if real is not None:
        if root.name == os.path.basename(root.path):  # still the default label: follow the folder
            root.name = os.path.basename(real) or real
        root.path = real
    db.commit()


def _forget_derived(db: Session, root_id: int) -> None:
    for model in (ObsEntry, ObsPeaks, ObsFolderColor, ObsFolderCover):
        db.execute(delete(model).where(model.root_id == root_id))


def _delete_yours(db: Session, root_id: int) -> None:
    db.execute(delete(ObsFavorite).where(ObsFavorite.root_id == root_id))
    db.execute(delete(ObsFolderAlias).where(ObsFolderAlias.root_id == root_id))


def remove_root(db: Session, root_id: int, keep: bool) -> None:
    """Remove a library from Observatory; its media files are never touched.

    The `removed_at` flag is committed first, so every route for the root answers 404 from then
    on, even while the rest is deleted. Its index (entries, peaks, folder colours, covers) and
    scan state go. `keep` leaves favorites and folder names (the root row stays, hidden, so they
    can come back); otherwise those and the row go too. The caller removes the cache files.
    """
    flag_removed(db, root_id)
    purge_removed(db, root_id, keep)


def flag_removed(db: Session, root_id: int) -> None:
    """Step one of a removal: hide the root (committed at once, so every route 404s)."""
    root = find_root(db, root_id)
    assert root is not None
    root.removed_at = now().isoformat()
    db.commit()


def purge_removed(db: Session, root_id: int, keep: bool) -> None:
    """Step two: delete a flagged root's derived data and scan state, plus (not `keep`) your
    favorites, names and the row itself. Safe to repeat."""
    root = db.get(ObsRoot, root_id)
    if root is None or root.removed_at is None:
        return
    _forget_derived(db, root_id)
    root.audio_start = None
    root.last_scan_at = None
    root.last_scan_status = None
    if not keep:
        _delete_yours(db, root_id)
        db.delete(root)
    db.commit()


def is_live(db: Session, root_id: int) -> bool:
    """Does this root exist and not carry the removed flag? A column query, so it never serves
    a cached object."""
    found = db.scalar(select(ObsRoot.id).where(ObsRoot.id == root_id, ObsRoot.removed_at.is_(None)))
    return found is not None


def purge_if_removed(db: Session, root_id: int) -> bool:
    """For a job that ended: True when its root was removed (or is gone), after deleting whatever
    derived data the job wrote late. Favorites and names are kept (a removal that deletes them
    does so itself)."""
    if is_live(db, root_id):
        return False
    purge_removed(db, root_id, keep=True)
    return True


def restore_root(db: Session, root_id: int) -> ObsRoot:
    """Bring a removed library back (the caller scans it). `CatalogueError` 409 when its folder
    is gone; `RootOverlaps` when another library now covers it."""
    root = db.get(ObsRoot, root_id)
    if root is None:
        raise UnknownRoot("Unknown folder")
    if root.removed_at is None:
        return root
    if not os.path.isdir(root.path):
        raise FolderGone(
            f"That folder is no longer there ({root.path}), so the library cannot come back."
        )
    check_free(db, root.path, ignore_id=root_id)
    root.removed_at = None
    db.commit()
    return root


def delete_removed_data(db: Session, root_id: int) -> None:
    """Forget the favorites and names kept for a removed library, and its hidden row."""
    root = db.get(ObsRoot, root_id)
    if root is None:
        raise UnknownRoot("Unknown folder")
    if root.removed_at is None:
        raise NotRemoved("That library is not removed")
    _forget_derived(db, root_id)
    _delete_yours(db, root_id)
    db.delete(root)
    db.commit()


def removed_roots(db: Session) -> list[RemovedRoot]:
    """Removed libraries, with how many favorites and folder names were kept for each."""
    out = []
    removed = db.scalars(
        select(ObsRoot).where(ObsRoot.removed_at.is_not(None)).order_by(ObsRoot.id)
    )
    for root in removed:
        favorites = db.scalar(
            select(func.count()).select_from(ObsFavorite).where(ObsFavorite.root_id == root.id)
        )
        names = db.scalar(
            select(func.count())
            .select_from(ObsFolderAlias)
            .where(ObsFolderAlias.root_id == root.id)
        )
        out.append(RemovedRoot(root.id, root.path, root.name, favorites or 0, names or 0))
    return out


def record_scan(db: Session, root_id: int, status: str, ok: bool = False) -> None:
    """Store a scan's outcome on its root; `last_scan_at` moves only after an ok scan."""
    root = db.get(ObsRoot, root_id)
    if root is None or root.removed_at is not None:
        return
    root.last_scan_status = status
    if ok:
        root.last_scan_at = now().isoformat()
    db.commit()
