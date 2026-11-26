"""`obs_meta` key/value helpers (the scanned root, last scan time and status)."""

import os

from sqlalchemy.orm import Session

from app.models.observatory import ObsEntry, ObsMeta, ObsPeaks


def get_meta(db: Session, key: str) -> str | None:
    row = db.get(ObsMeta, key)
    return row.value if row is not None else None


def reset_catalogue(db: Session, new_root: str | None = None) -> None:
    """Forget the derived index (entries, peaks, last scan) and adopt `new_root`.

    The stored `root` becomes the realpath of `new_root` (the form `scan_root` compares), or is
    removed when None so the next scan records whichever root it is given. Without that the
    next scan of the new root would still be refused as `root_changed`.

    Favorites, folder names and covers are yours and are never deleted here; deciding what to
    do with them is the caller's, with the owner's confirmation.
    """
    db.query(ObsEntry).delete()
    db.query(ObsPeaks).delete()
    db.query(ObsMeta).filter(ObsMeta.key.in_(("last_scan_at", "last_scan_status", "root"))).delete()
    if new_root is not None:
        db.add(ObsMeta(key="root", value=os.path.realpath(new_root)))
    db.commit()


def set_meta(db: Session, key: str, value: str) -> None:
    row = db.get(ObsMeta, key)
    if row is None:
        db.add(ObsMeta(key=key, value=value))
    else:
        row.value = value
    db.commit()
