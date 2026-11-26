"""Observatory's roots: the media folders it browses, one `obs_root` row each.

A root's path is always a realpath, and no root may equal, sit inside or contain another, or the
same files would be indexed twice. Everything else in Observatory is scoped by a root's id.
"""

import os

from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.observatory import ObsEntry, ObsFolderColor, ObsPeaks, ObsRoot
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


def list_roots(db: Session) -> list[ObsRoot]:
    return list(db.scalars(select(ObsRoot).order_by(ObsRoot.position, ObsRoot.id)))


def find_root(db: Session, root_id: int | None) -> ObsRoot | None:
    """The root with this id, or the first by position when `root_id` is None (None again when
    no root exists yet). An id that is not a root is `UnknownRoot`."""
    if root_id is None:
        return db.scalars(select(ObsRoot).order_by(ObsRoot.position, ObsRoot.id).limit(1)).first()
    root = db.get(ObsRoot, root_id)
    if root is None:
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
    for other in list_roots(db):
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


def record_scan(db: Session, root_id: int, status: str, ok: bool = False) -> None:
    """Store a scan's outcome on its root; `last_scan_at` moves only after an ok scan."""
    root = db.get(ObsRoot, root_id)
    if root is None:
        return
    root.last_scan_status = status
    if ok:
        root.last_scan_at = now().isoformat()
    db.commit()
