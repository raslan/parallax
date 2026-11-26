"""`obs_meta` generic key/value helpers. Per-root facts (path, last scan) live in `obs_root`,
see `observatory_roots`."""

from sqlalchemy.orm import Session

from app.models.observatory import ObsMeta


def get_meta(db: Session, key: str) -> str | None:
    row = db.get(ObsMeta, key)
    return row.value if row is not None else None


def set_meta(db: Session, key: str, value: str) -> None:
    row = db.get(ObsMeta, key)
    if row is None:
        db.add(ObsMeta(key=key, value=value))
    else:
        row.value = value
    db.commit()
