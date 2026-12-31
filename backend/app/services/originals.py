"""Backups in `_originals/<kind>/`, one `Backup` record each: the one home for moving a file out
of the way, putting it back and deleting it, for video, audio and images.

Every function commits on the session it is given, so a caller must have nothing else unsaved.
Catalogue rows, thumbnails of library files and stats belong to the caller.
"""

import contextlib
import hashlib
import logging
import os
import shutil
from collections.abc import Callable
from dataclasses import dataclass

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import DATA_DIR
from app.models.original import Backup
from app.services.observatory_data import letting_go

logger = logging.getLogger(__name__)

ROOT = "_originals"
THUMBNAIL_DIR = os.path.join(DATA_DIR, "originals-thumbnails")
# `.ignore` hides the whole tree from Jellyfin; `.plexignore` hides a kind folder from Plex.
_IGNORE_FILES = {".ignore": "", ".plexignore": "*\n"}


class Missing(Exception):
    """The backup file is not on disk."""


class Changed(Exception):
    """The backup file is not the one that was put there."""


class NameTaken(Exception):
    def __init__(self, name: str, suggestion: str):
        super().__init__(name)
        self.name = name
        self.suggestion = suggestion


@dataclass(frozen=True)
class Restored:
    path: str
    clip_path: str | None
    removed_result: str | None
    result_size: int | None


def sha256(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _write_ignore(folder: str, name: str) -> None:
    path = os.path.join(folder, name)
    if not os.path.exists(path):
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(_IGNORE_FILES[name])


def _ensure_folder(path: str, kind: str) -> str:
    root = os.path.join(os.path.dirname(path), ROOT)
    folder = os.path.join(root, kind)
    os.makedirs(folder, exist_ok=True)
    _write_ignore(root, ".ignore")
    _write_ignore(folder, ".plexignore")
    return folder


def _tidy(folder: str) -> None:
    """Remove a kind folder, then `_originals`, once only ignore files are left in it."""
    for level in (folder, os.path.dirname(folder)):
        try:
            names = os.listdir(level)
            if any(n not in _IGNORE_FILES for n in names):
                return
            for n in names:
                os.remove(os.path.join(level, n))
            os.rmdir(level)
        except OSError:
            return


def _free(
    directory: str,
    stem: str,
    exts: list[str],
    pattern: str,
    taken: Callable[[str], bool] = os.path.exists,
) -> str:
    """`stem`, or the first `pattern` of it, with `stem + ext` free for every ext."""
    candidate, n = stem, 0
    while any(taken(os.path.join(directory, candidate + e)) for e in exts):
        n += 1
        candidate = pattern.format(stem=stem, n=n)
    return candidate


def _move_pair(photo: tuple[str, str], clip: tuple[str, str] | None) -> None:
    """Move the file, then its clip; if the clip fails, put the file back and re-raise."""
    shutil.move(*photo)
    if clip is None:
        return
    try:
        shutil.move(*clip)
    except Exception:
        try:
            shutil.move(photo[1], photo[0])
        except Exception:
            logger.exception("Could not put %s back after its clip failed to move", photo[0])
        raise


def thumbnail_path(record_id: int) -> str:
    return os.path.join(THUMBNAIL_DIR, f"{record_id}.jpg")


def drop_thumbnail(record_id: int) -> None:
    with contextlib.suppress(FileNotFoundError):
        os.remove(thumbnail_path(record_id))


def _forget(db: Session, record: Backup) -> None:
    """Drop a record whose file is gone or back, and its thumbnail. Commits."""
    drop_thumbnail(record.id)  # SQLite reuses ids
    db.delete(record)
    db.commit()


def back_up(
    db: Session,
    kind: str,
    path: str,
    clip_path: str | None = None,
    original_path: str | None = None,
) -> Backup:
    """Move `path` (and its clip) into `_originals/<kind>/` beside it, never overwriting.

    The record is saved first as pending, so a stop in between is resolved by `recover`.
    `original_path` is where Restore puts it back when that is not `path`, for a file
    an older version already moved aside (`compat.py`).
    """
    size = os.path.getsize(path)
    origin = original_path or path
    folder = _ensure_folder(origin, kind)
    stem, ext = os.path.splitext(os.path.basename(origin))
    clip_ext = os.path.splitext(clip_path)[1] if clip_path else None

    def taken(name: str) -> bool:
        # A record keeps its name when its file is deleted outside the app.
        recorded = db.query(Backup.id).filter(Backup.backup_path == name).first()
        return recorded is not None or os.path.exists(name)

    name = _free(folder, stem, [ext, clip_ext] if clip_ext else [ext], "{stem}_{n}", taken)
    record = Backup(
        kind=kind,
        original_path=origin,
        backup_path=os.path.join(folder, name + ext),
        backup_size=size,
        clip_backup_path=os.path.join(folder, name + clip_ext) if clip_ext else None,
        clip_size=os.path.getsize(clip_path) if clip_path else None,
        state="pending",
    )
    db.add(record)
    db.commit()
    clip = None
    if clip_path and record.clip_backup_path:
        clip = (clip_path, record.clip_backup_path)
    try:
        with letting_go(path):
            _move_pair((path, record.backup_path), clip)
    except Exception:
        db.delete(record)
        db.commit()
        _tidy(folder)
        raise
    record.state = "done"
    db.commit()
    return record


def set_result(db: Session, record: Backup, result_path: str) -> None:
    """Remember the exact file a job wrote in the original's place."""
    record.result_path = result_path
    record.result_size = os.path.getsize(result_path)
    record.result_hash = sha256(result_path)
    db.commit()


def put_back(db: Session, record: Backup) -> None:
    """Undo a back-up whose job then failed: the files go back and the record goes."""
    _move_pair((record.backup_path, record.original_path), _clip_pair(record, record.original_path))
    folder = os.path.dirname(record.backup_path)
    _forget(db, record)
    _tidy(folder)


@dataclass(frozen=True)
class Aside:
    """One back-up made by a job thread, which holds no session of its own."""

    sessions: Callable[[], Session]
    record_id: int
    path: str  # where the backup is

    def undo(self) -> None:
        with self.sessions() as db:
            put_back(db, db.get_one(Backup, self.record_id))

    def done(self, result_path: str) -> None:
        """Link the result. A failure only costs Restore the right to remove that file."""
        try:
            with self.sessions() as db:
                set_result(db, db.get_one(Backup, self.record_id), result_path)
        except (OSError, SQLAlchemyError):
            logger.warning("Could not record the result %s", result_path, exc_info=True)


def keep_aside(sessions: Callable[[], Session], kind: str, path: str) -> Aside:
    with sessions() as db:
        record = back_up(db, kind, path)
        return Aside(sessions, record.id, record.backup_path)


def _clip_name(record: Backup, path: str) -> str | None:
    """Where the clip belongs beside `path`."""
    if not record.clip_backup_path:
        return None
    return os.path.splitext(path)[0] + os.path.splitext(record.clip_backup_path)[1]


def _clip_pair(record: Backup, path: str) -> tuple[str, str] | None:
    """(where the clip is backed up, where it goes beside `path`)."""
    dest = _clip_name(record, path)
    if record.clip_backup_path is None or dest is None:
        return None
    return record.clip_backup_path, dest


def _unchanged_result(record: Backup) -> str | None:
    path = record.result_path
    if not path or not os.path.isfile(path):
        return None
    if os.path.getsize(path) != record.result_size or sha256(path) != record.result_hash:
        return None
    return path


def _destination(record: Backup, result: str | None, numbered: bool) -> str:
    """The original's path, or `name (n)` beside it when asked for one."""
    target = record.original_path
    taken = [
        p for p in (target, _clip_name(record, target)) if p and p != result and os.path.exists(p)
    ]
    if not taken:
        return target
    folder = os.path.dirname(target)
    stem, ext = os.path.splitext(os.path.basename(target))
    clip = _clip_name(record, target)
    exts = [ext, os.path.splitext(clip)[1]] if clip else [ext]
    free = os.path.join(folder, _free(folder, stem, exts, "{stem} ({n})") + ext)
    if not numbered:
        raise NameTaken(os.path.basename(taken[0]), os.path.basename(free))
    return free


def _check_backup(record: Backup) -> None:
    for path, size in (
        (record.backup_path, record.backup_size),
        (record.clip_backup_path, record.clip_size),
    ):
        if path is None:
            continue
        if not os.path.isfile(path):
            raise Missing(os.path.basename(path))
        if os.path.getsize(path) != size:
            raise Changed(os.path.basename(path))


def restore(db: Session, record: Backup, numbered: bool = False) -> Restored:
    """Move a backup back, replacing only the unchanged file a job made from it.

    Anything else using the name raises `NameTaken` before anything moves; `numbered` restores
    beside it instead. The record goes once the file is back.
    """
    _check_backup(record)
    result = _unchanged_result(record)
    dest = _destination(record, result, numbered)
    result_size = record.result_size if result else None
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    aside = None
    if result is not None:
        aside = os.path.join(
            os.path.dirname(result), f".{os.path.basename(result)}.{record.id}.restoring"
        )
        shutil.move(result, aside)
    clip = _clip_pair(record, dest)
    try:
        _move_pair((record.backup_path, dest), clip)
    except Exception:
        if aside is not None and result is not None:
            shutil.move(aside, result)
        raise
    if aside is not None:
        try:
            os.remove(aside)
        except OSError:
            logger.warning("Could not delete the replaced copy %s", aside, exc_info=True)
    folder = os.path.dirname(record.backup_path)
    _forget(db, record)
    _tidy(folder)
    return Restored(dest, clip[1] if clip else None, result, result_size)


def delete(db: Session, record: Backup) -> int:
    """Delete the backup's files and its record; returns the bytes freed."""
    freed = 0
    for path in (record.backup_path, record.clip_backup_path):
        if path and os.path.isfile(path):
            freed += os.path.getsize(path)
            os.remove(path)
    folder = os.path.dirname(record.backup_path)
    _forget(db, record)
    _tidy(folder)
    return freed


def delete_stray(path: str) -> None:
    """Delete a file in `_originals/<kind>/` that has no record; `path` came from `unrecorded`."""
    os.remove(path)
    _tidy(os.path.dirname(path))


def under(db: Session, kind: str, folder: str) -> list[Backup]:
    """The finished records of `kind` for files inside `folder`."""
    prefix = folder.rstrip(os.sep) + os.sep
    rows = db.query(Backup).filter(Backup.kind == kind, Backup.state == "done")
    return [r for r in rows.order_by(Backup.id) if r.original_path.startswith(prefix)]


def unrecorded(db: Session, kind: str, folder: str) -> list[str]:
    """Files in `_originals/<kind>/` under `folder` that no record knows about."""
    known: set[str] = set()
    for backup, clip in db.query(Backup.backup_path, Backup.clip_backup_path):
        known.update(p for p in (backup, clip) if p)
    found: list[str] = []
    for root, _dirs, files in os.walk(folder):
        if os.path.basename(root) != kind or os.path.basename(os.path.dirname(root)) != ROOT:
            continue
        for name in sorted(files):
            path = os.path.join(root, name)
            if name not in _IGNORE_FILES and path not in known:
                found.append(path)
    return found


def recover(db: Session) -> None:
    """Resolve back-ups a stop interrupted: finished if the file moved, else forgotten."""
    for record in db.query(Backup).filter(Backup.state == "pending").all():
        if not os.path.isfile(record.backup_path):
            db.delete(record)
            continue
        clip = _clip_name(record, record.original_path)
        if record.clip_backup_path and clip and os.path.isfile(clip):
            if not os.path.exists(record.clip_backup_path):
                shutil.move(clip, record.clip_backup_path)
        record.state = "done"
    db.commit()
