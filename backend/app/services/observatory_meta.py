"""`obs_meta` key/value helpers (the scanned root, last scan time and status)."""

from sqlalchemy.orm import Session

from app.models.observatory import ObsEntry, ObsMeta, ObsPeaks


def get_meta(db: Session, key: str) -> str | None:
    row = db.get(ObsMeta, key)
    return row.value if row is not None else None


def reset_catalogue(db: Session) -> None:
    """Forget the derived index (entries, peaks, last scan) for a new root.

    Favorites, folder names and covers are yours and are never deleted here; deciding what to
    do with them is the caller's, with the owner's confirmation.
    """
    db.query(ObsEntry).delete()
    db.query(ObsPeaks).delete()
    db.query(ObsMeta).filter(ObsMeta.key.in_(("last_scan_at", "last_scan_status"))).delete()
    db.commit()


def set_meta(db: Session, key: str, value: str) -> None:
    row = db.get(ObsMeta, key)
    if row is None:
        db.add(ObsMeta(key=key, value=value))
    else:
        row.value = value
    db.commit()
