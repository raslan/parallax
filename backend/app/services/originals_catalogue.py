"""What the Originals page shows and does, per media kind: listing the records under each library
and putting the catalogue rows right after a restore. The files themselves are `originals`'."""

import contextlib
import logging
import os
import threading
from collections.abc import Callable
from dataclasses import dataclass
from functools import partial

from sqlalchemy.orm import Session

from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.original import Backup
from app.services import fs_watcher, job_files, observatory_data, originals, stats
from app.services.common import apply_lock
from app.services.image_scanner import forget_image_row, generate_thumbnail
from app.services.scanner import grab_frame
from app.services.thumbnail_common import (
    IMAGE_THUMB_SEMAPHORE,
    VIDEO_THUMB_SEMAPHORE,
    get_or_create,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Kind:
    name: str
    library_model: type
    # Puts the catalogue right after restores, once per request.
    refresh: Callable[[Session, list[originals.Restored]], None]


def refresh_rows(
    model: type,
    rescan: Callable,
    reset_at_field: str,
    dotted_extension: bool,
    db: Session,
    restored: list[originals.Restored],
) -> None:
    """Video and audio: point the row of the removed result (or of the file's own name) at the
    restored file and probe it now. With no row, the watcher adds one. Video rows store their
    extension without the dot ("mkv"), audio rows with it (".mp3")."""
    for done in restored:
        row = db.query(model).filter(model.path == done.removed_result).first()
        if row is None:
            row = db.query(model).filter(model.path == done.path).first()
        if row is None:
            continue
        extension = os.path.splitext(done.path)[1].lower()
        row.path = done.path
        row.filename = os.path.basename(done.path)
        row.extension = extension if dotted_extension else extension.lstrip(".")
        row.status = "unknown"
        setattr(row, reset_at_field, None)
        db.commit()
        rescan(db, row)


def refresh_images(db: Session, restored: list[originals.Restored]) -> None:
    """Images: drop the removed result's row, then let the watcher's reconcile add the restored
    files, which also scans them and pairs a Live Photo's clip."""
    gone = [p for done in restored for p in (done.removed_result, done.path) if p]
    for row in db.query(ImageFile).filter(ImageFile.path.in_(gone)).all():
        forget_image_row(db, row)
    db.commit()
    for library in db.query(ImageLibrary).all():
        prefix = library.path.rstrip(os.sep) + os.sep
        changed = frozenset(
            p
            for done in restored
            for p in (done.path, done.clip_path)
            if p and p.startswith(prefix)
        )
        if changed:
            fs_watcher._apply("image", library.id, changed)


def _size(path: str | None) -> int | None:
    try:
        return os.path.getsize(path) if path else None
    except OSError:
        return None


def _entry(record: Backup, library) -> dict:
    missing = not os.path.isfile(record.backup_path)
    original_size = record.backup_size + (record.clip_size or 0)
    current_size = _size(record.result_path)
    return {
        "id": record.id,
        "path": record.backup_path,
        "original_path": record.original_path,
        "filename": os.path.basename(record.original_path),
        "library_id": library.id,
        "library_name": library.name,
        "original_size": original_size,
        "replaced": record.result_path is not None,
        "current_path": record.result_path if current_size is not None else None,
        "current_size": current_size,
        "savings_bytes": None if current_size is None else original_size - current_size,
        "missing": missing,
        "live": record.clip_backup_path is not None,
    }


def _stray(path: str, library) -> dict:
    """A file in `_originals/` with no record: listed so it can be seen and deleted."""
    return {
        "id": None,
        "path": path,
        "original_path": None,
        "filename": os.path.basename(path),
        "library_id": library.id,
        "library_name": library.name,
        "original_size": _size(path) or 0,
        "replaced": False,
        "current_path": None,
        "current_size": None,
        "savings_bytes": None,
        "missing": False,
        "live": False,
    }


def _libraries(kind: Kind, db: Session, library_id: int | None) -> list:
    if library_id is None:
        return db.query(kind.library_model).order_by(kind.library_model.name).all()
    library = db.get(kind.library_model, library_id)
    return [library] if library else []


def listing(kind: Kind, db: Session, library_id: int | None = None) -> dict:
    entries: list[dict] = []
    for library in _libraries(kind, db, library_id):
        entries += [_entry(r, library) for r in originals.under(db, kind.name, library.path)]
        entries += [_stray(p, library) for p in originals.unrecorded(db, kind.name, library.path)]
    return {
        "entries": entries,
        "total_original_bytes": sum(e["original_size"] for e in entries),
        "total_current_bytes": sum(e["current_size"] or 0 for e in entries),
        "total_savings_bytes": sum(e["savings_bytes"] or 0 for e in entries),
    }


def _put_back(kind: Kind, db: Session, record: Backup, numbered: bool) -> originals.Restored:
    # A job would write its own result over what is put back, with the backup already used up.
    job_files.refuse_busy_paths([record.original_path, record.result_path])
    original_size = record.backup_size + (record.clip_size or 0)
    with apply_lock:  # not while a swap or the watcher is working on the same files
        done = originals.restore(db, record, numbered)
    if done.removed_result and done.removed_result != done.path:
        observatory_data.follow_rename(done.removed_result, done.path)
    # After the commit: the stat has its own session and must not contend for the lock.
    stats.record_restore(kind.name, original_size, done.result_size)
    return done


def restore(kind: Kind, db: Session, record: Backup, numbered: bool = False) -> str:
    done = _put_back(kind, db, record, numbered)
    kind.refresh(db, [done])
    return done.path


def _failure(record_id: int, record: Backup | None, error: str) -> dict:
    name = os.path.basename(record.original_path) if record else str(record_id)
    return {"id": record_id, "name": name, "error": error}


def restore_batch(kind: Kind, db: Session, ids: list[int], numbered: bool = False) -> dict:
    """Restore many, the oldest backup of each file only, so it ends at the true original."""
    done: set[str] = set()
    restored: list[originals.Restored] = []
    result: dict = {"restored": 0, "failed": [], "taken": []}
    for record_id in sorted(ids):
        record = db.get(Backup, record_id)
        if record is None or record.kind != kind.name:
            result["failed"].append(_failure(record_id, None, "No such backup"))
            continue
        target = record.original_path
        if target in done:
            why = "Kept: an older backup of this file was restored"
            result["failed"].append(_failure(record_id, record, why))
            continue
        try:
            restored.append(_put_back(kind, db, record, numbered))
        except originals.NameTaken as taken:
            result["taken"].append(
                {"id": record_id, "name": taken.name, "suggestion": taken.suggestion}
            )
            continue
        except originals.Missing:
            result["failed"].append(_failure(record_id, record, "The backup file is missing"))
            continue
        except originals.Changed:
            result["failed"].append(_failure(record_id, record, "The backup file has changed"))
            continue
        except job_files.FilesBusy as busy:
            result["failed"].append(_failure(record_id, record, str(busy)))
            continue
        except OSError as exc:
            logger.warning("Restore of %s failed", record.backup_path, exc_info=True)
            result["failed"].append(_failure(record_id, record, str(exc)))
            continue
        done.add(target)
        result["restored"] += 1
    kind.refresh(db, restored)
    return result


def leftovers(db: Session, kind: str, folder: str) -> dict:
    """What removing a library at `folder` would leave behind or delete."""
    paths = [r.backup_path for r in originals.under(db, kind, folder)]
    paths += [r.clip_backup_path for r in originals.under(db, kind, folder) if r.clip_backup_path]
    paths += originals.unrecorded(db, kind, folder)
    sizes = [s for s in map(_size, paths) if s is not None]
    return {
        "has_leftovers": bool(sizes),
        "dir_name": f"{originals.ROOT}/{kind}",
        "count": len(sizes),
        "total_bytes": sum(sizes),
    }


def drop_thumbnails(db: Session, kind: str, folder: str) -> None:
    """A removed library keeps its originals' records only; thumbnails are made again on view."""
    for record in originals.under(db, kind, folder):
        originals.drop_thumbnail(record.id)


def _make_thumbnail(kind: str, source: str, out_path: str) -> bool:
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    tmp = f"{out_path}.{threading.get_ident()}.tmp.jpg"
    try:
        if kind == "video":
            if not grab_frame(source, tmp):
                return False
        else:
            generate_thumbnail(source, tmp)
        os.replace(tmp, out_path)
        return True
    except (OSError, ValueError):
        logger.warning("No thumbnail for %s", source, exc_info=True)
        return False
    finally:
        with contextlib.suppress(FileNotFoundError):
            os.remove(tmp)


def thumbnail(kind: str, record_id: int, source: str) -> str | None:
    """The backup's thumbnail, made on first view. None for audio or a file that will not decode."""
    if kind == "audio" or not os.path.isfile(source):
        return None
    out_path = originals.thumbnail_path(record_id)
    semaphore = VIDEO_THUMB_SEMAPHORE if kind == "video" else IMAGE_THUMB_SEMAPHORE
    return get_or_create(
        out_path, partial(_make_thumbnail, kind, source, out_path), semaphore=semaphore
    )


def delete_under(db: Session, kind: str, folder: str) -> None:
    """Delete every original under `folder`. One that cannot be deleted is logged and kept."""
    for record in originals.under(db, kind, folder):
        try:
            originals.delete(db, record)
        except OSError:
            logger.warning("Could not delete %s", record.backup_path, exc_info=True)
    for path in originals.unrecorded(db, kind, folder):
        try:
            originals.delete_stray(path)
        except OSError:
            logger.warning("Could not delete %s", path, exc_info=True)


def delete_stray(kind: Kind, db: Session, path: str) -> bool:
    """Delete a no-record file, only if the listing itself would show it."""
    for library in _libraries(kind, db, None):
        if path in originals.unrecorded(db, kind.name, library.path):
            originals.delete_stray(path)
            return True
    return False
