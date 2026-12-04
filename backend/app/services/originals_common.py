"""Shared `_originals/` backup mechanism, parametrised over media kind.

`api/originals.py` (video) and `api/audio_originals.py` (audio) are thin route
wrappers around these functions. All of this is pure `_originals/`-directory
path logic — walk for `_originals` dirs, match the same-stem current file,
restore via `shutil.move`, reset + re-probe the DB row. None of it is
codec-aware; the only per-kind variation is which SQLAlchemy models and which
rescan function to use, carried by `OriginalsKind`.
"""

import os
import re
import shutil
from collections.abc import Callable, Collection
from dataclasses import dataclass

from fastapi import HTTPException

from app.models.file import FileStatus
from app.services import stats


@dataclass(frozen=True)
class OriginalsKind:
    library_model: type  # Library | AudioLibrary
    file_model: type  # File | AudioFile
    rescan_fn: Callable  # scanner.rescan_file | audio_scanner.rescan_audio_file
    route_prefix: str  # "/originals" | "/audio-originals"
    reset_at_field: str = "transcoded_at"  # File.transcoded_at | AudioFile.compressed_at
    media: str = "video"  # stats media bucket: video | audio
    # The kind's media extensions (with dot). The same-stem fallback below only considers files
    # of this kind, so a `movie.srt` / `movie.nfo` next to a vanished video is not "the current
    # file". None = any extension.
    extensions: Collection[str] | None = None
    # How the `extension` column is stored: video rows have none ("mkv"), audio rows keep it
    # (".mp3"). A restore must write the kind's own form or `/files` sorts the two apart.
    dotted_extension: bool = False


def move_to_originals(path: str, filename: str, file_id: int) -> str:
    """Move `path` into a sibling `_originals/` folder and return where it went.

    Never overwrites: if `_originals/<filename>` is taken (an earlier removal of a same-named
    file) the backup becomes `<stem>_<file_id>.<ext>`, then `<stem>_<file_id>_<n>.<ext>`.
    `shutil.move` onto an existing file replaces it, and that older backup may be the only copy.
    """
    originals_dir = os.path.join(os.path.dirname(path), "_originals")
    os.makedirs(originals_dir, exist_ok=True)
    dest = os.path.join(originals_dir, filename)
    if os.path.exists(dest):
        base, ext = os.path.splitext(filename)
        dest = os.path.join(originals_dir, f"{base}_{file_id}{ext}")
        n = 1
        while os.path.exists(dest):
            dest = os.path.join(originals_dir, f"{base}_{file_id}_{n}{ext}")
            n += 1
    shutil.move(path, dest)
    return dest


def back_up(sessions: Callable, file_model: type, path: str) -> str:
    """`move_to_originals` for a job that only has the path: the collision suffix is the id of the
    file's row (0 when it has none). `sessions` is the caller's `SessionLocal`."""
    db = sessions()
    try:
        row_id = db.query(file_model.id).filter(file_model.path == path).scalar() or 0
    finally:
        db.close()
    return move_to_originals(path, os.path.basename(path), row_id)


def _backup_path(path: str) -> str:
    """The normalised path of one backup, which must be a file directly inside an `_originals`
    folder. Normalised *before* the check: `.../_originals/../movie.mp4` contains the text
    '/_originals/' but is the live movie, and a substring test let a delete or restore through."""
    clean = os.path.normpath(path)
    if os.path.basename(os.path.dirname(clean)) != "_originals":
        raise HTTPException(400, "Path is not inside an _originals directory")
    return clean


def _stem(path: str) -> str:
    return os.path.splitext(os.path.basename(path))[0]


def _extension(path: str) -> str:
    return os.path.splitext(path)[1].lower()


# The names `move_to_originals` gives a second and later backup: `<stem>_<id>[_<n>]`.
_SUFFIXED = (re.compile(r"(.+)_(\d{1,18})_\d{1,18}"), re.compile(r"(.+)_(\d{1,18})"))


def _identify(kind: OriginalsKind, db, path: str) -> tuple[str, int | None]:
    """(stem of the file this backup was taken from, its row id when the name carries one).

    `movie_7` is a later backup of `movie` only while row 7 is `movie` in that folder; otherwise
    the number is part of the name. 409 when it could be either, because a file really called
    `movie_7` is there too.
    """
    parent = os.path.dirname(os.path.dirname(path))
    name = os.path.basename(path)
    for pattern in _SUFFIXED:
        match = pattern.fullmatch(_stem(path))
        row = db.get(kind.file_model, int(match[2])) if match else None
        if row is None or os.path.dirname(row.path) != parent or _stem(row.path) != match[1]:
            continue
        if os.path.isfile(os.path.join(parent, name)):
            raise HTTPException(
                409,
                f"{name} could be a backup of {name} or of {os.path.basename(row.path)}, "
                "so nothing was changed",
            )
        return match[1], row.id
    return _stem(path), None


def _other_backups(kind: OriginalsKind, db, path: str, stem: str) -> list[str | None]:
    """The other backups of `stem` beside `path`. None stands for a name that could be either
    of two files' backup, so it may or may not be one."""
    originals_dir = os.path.dirname(path)
    others: list[str | None] = []
    for name in os.listdir(originals_dir):
        other = os.path.join(originals_dir, name)
        if other == path or (
            kind.extensions is not None and _extension(name) not in kind.extensions
        ):
            continue
        try:
            if _identify(kind, db, other)[0] == stem:
                others.append(other)
        except HTTPException:
            others.append(None)
    return others


def _job_could_make(kind: OriginalsKind, db, backup: str, current: str) -> bool:
    """Whether a Compress or Toolbox job on `backup` could have written `current`."""
    was, now = _extension(backup), _extension(current)
    if was == now:
        return True
    if kind.media == "audio":
        # One of the Compress codecs, and stamped by it: not a copy Duplicates kept.
        row = db.query(kind.file_model).filter(kind.file_model.path == current).first()
        stamped = row is not None and getattr(row, kind.reset_at_field) is not None
        return now in (".mp3", ".opus", ".m4a") and stamped
    return (now == ".mkv" and was in (".webm", ".flv", ".avi", ".wmv")) or (
        was == ".m4v" and now == ".mp4"
    )


def _locate(kind: OriginalsKind, db, path: str) -> tuple[str, str | None, int | None]:
    """(where this backup restores to, the file there now that it is a version of, row id from
    its name). The second is None when there is no such file, or no telling which it is."""
    parent = os.path.dirname(os.path.dirname(path))
    stem, row_id = _identify(kind, db, path)
    restore_path = os.path.join(parent, stem + os.path.splitext(path)[1])
    if os.path.isfile(restore_path):
        return restore_path, restore_path, row_id

    row = db.get(kind.file_model, row_id) if row_id else None
    if row is not None and os.path.isfile(row.path):
        return restore_path, row.path, row_id

    # A job may have changed the extension (e.g. .webm -> .mkv): the one same-stem media file.
    try:
        names = os.listdir(parent)
    except OSError:
        names = []
    found = [
        os.path.join(parent, n)
        for n in names
        if _stem(n) == stem
        and (kind.extensions is None or _extension(n) in kind.extensions)
        and os.path.isfile(os.path.join(parent, n))
    ]
    current = found[0] if len(found) == 1 else None
    if current:
        # A backup that may not be this file's never vouches for it. The others are read only
        # when its own does not: reading them for every entry made the list quadratic.
        if not _job_could_make(kind, db, path, current) and not any(
            _job_could_make(kind, db, backup, current)
            for backup in filter(None, _other_backups(kind, db, path, stem))
        ):
            current = None  # somebody else's file, e.g. the duplicate that was kept
    return restore_path, current, row_id


def scan_library_originals(kind: OriginalsKind, library, db) -> list[dict]:
    entries: list[dict] = []
    base = library.path.rstrip("/")
    if not os.path.isdir(base):
        return entries

    for root, _dirs, files in os.walk(base):
        if os.path.basename(root) != "_originals":
            continue
        for filename in sorted(files):
            original_path = os.path.join(root, filename)
            try:
                original_size = os.path.getsize(original_path)
            except OSError:
                continue

            try:
                current_path = _locate(kind, db, original_path)[1]
            except HTTPException:
                current_path = None  # could be either of two files: Restore says which
            current_size: int | None = None
            if current_path is not None:
                try:
                    current_size = os.path.getsize(current_path)
                except OSError:
                    pass

            savings = (original_size - current_size) if current_size is not None else None

            entries.append(
                {
                    "path": original_path,
                    "filename": filename,
                    "library_id": library.id,
                    "library_name": library.name,
                    "original_size": original_size,
                    "current_path": current_path,
                    "current_size": current_size,
                    "savings_bytes": savings,
                }
            )

    return entries


def build_summary(entries: list[dict]) -> dict:
    total_orig = sum(e["original_size"] for e in entries)
    total_current = sum(e["current_size"] for e in entries if e["current_size"] is not None)
    total_savings = sum(e["savings_bytes"] for e in entries if e["savings_bytes"] is not None)
    return {
        "entries": entries,
        "total_original_bytes": total_orig,
        "total_current_bytes": total_current,
        "total_savings_bytes": total_savings,
    }


def delete_original(db, path: str) -> None:
    """Delete one `_originals/` backup file. Kind-agnostic — pure path op."""
    path = _backup_path(path)
    if not os.path.isfile(path):
        raise HTTPException(404, "File not found")
    os.remove(path)
    # Clean up empty _originals dir
    originals_dir = os.path.dirname(path)
    try:
        if not os.listdir(originals_dir):
            os.rmdir(originals_dir)
    except OSError:
        pass


def restore_one(kind: OriginalsKind, db, path: str) -> str:
    """Restore one file from _originals/. Returns the restored path.

    The current file is replaced only when it has the very name being restored and this is its
    one backup. With other backups, or a `_<id>` name, it may be the only copy of an earlier
    restore, so it moves to `_originals/` instead. So does a file of another extension: nothing
    on disk or in its row proves it is a job's result and not a duplicate that was kept. A file
    that is not a version of this backup is never touched.

    Raises HTTPException on validation failure (bad path, missing file) —
    callers that loop over many paths should catch HTTPException per item
    rather than let one bad path abort the whole batch.
    """
    path = _backup_path(path)
    if not os.path.isfile(path):
        raise HTTPException(404, "Original file not found")

    originals_dir = os.path.dirname(path)
    restore_path, current, row_id = _locate(kind, db, path)
    filename = os.path.basename(restore_path)
    keep = current is not None and (
        # One that may be another backup counts: err towards keeping.
        row_id is not None
        or bool(_other_backups(kind, db, path, _stem(restore_path)))
        or current != restore_path
    )

    file_model = kind.file_model
    file_obj = db.query(file_model).filter(file_model.path == restore_path).first()
    if not file_obj and current:
        file_obj = db.query(file_model).filter(file_model.path == current).first()

    original_size = os.path.getsize(path)
    current_size = os.path.getsize(current) if current else None

    kept = None
    if keep:
        backup_id = file_obj.id if file_obj else row_id or 0
        kept = move_to_originals(current, os.path.basename(current), backup_id)
    try:
        # Over the current file when it has this very name, which only an unkept one still does.
        shutil.move(path, restore_path)
    except Exception:
        if kept:
            shutil.move(kept, current)
        raise

    # Clean up empty _originals dir
    try:
        if not os.listdir(originals_dir):
            os.rmdir(originals_dir)
    except OSError:
        pass

    # Reset the DB record so the file shows as needing repair again, then
    # re-probe it immediately — the restored file is real content the user is
    # about to look at, it shouldn't sit on stale pre-restore metadata until
    # the filesystem watcher's 30s debounce gets around to it.
    if file_obj:
        file_obj.status = FileStatus.UNKNOWN
        setattr(file_obj, kind.reset_at_field, None)
        file_obj.path = restore_path
        file_obj.filename = filename
        ext = os.path.splitext(filename)[1].lower()
        file_obj.extension = ext if kind.dotted_extension else ext.lstrip(".")
        db.commit()
        kind.rescan_fn(db, file_obj)

    # After the commit: the stat has its own session and must not contend for the lock.
    stats.record_restore(kind.media, original_size, current_size)
    return restore_path


def restore_batch(kind: OriginalsKind, db, paths: list[str]) -> dict:
    """Restore many, one backup per file: of several, the one moved aside first (the oldest, so
    "Restore all" ends at the true original). The others stay and are listed in `failed`."""

    def age(path: str) -> tuple[int, int, str]:
        try:
            moved = os.stat(path).st_ctime_ns  # set when it was renamed into `_originals/`
        except OSError:
            moved = 0
        name = os.path.basename(path)
        return moved, len(name), name

    def target(path: str) -> str:
        try:
            restore_path, current, _ = _locate(kind, db, _backup_path(path))
        except (HTTPException, OSError):
            return path  # `restore_one` reports what is wrong with it
        return current or restore_path

    targets = {path: target(path) for path in paths}  # before any restore renames anything
    done: set[str] = set()
    restored = 0
    failed: list[dict] = []
    for path in sorted(paths, key=age):
        try:
            if targets[path] in done:
                raise HTTPException(409, "Kept: an older backup of this file was restored")
            restore_one(kind, db, path)
            done.add(targets[path])
            restored += 1
        except HTTPException as e:
            failed.append({"path": path, "error": e.detail})
        except Exception as e:
            failed.append({"path": path, "error": str(e)})
    return {"restored": restored, "failed": failed}


def delete_library_originals(kind: OriginalsKind, db, library_id: int) -> None:
    lib = db.get(kind.library_model, library_id)
    if not lib:
        raise HTTPException(404, "Library not found")

    entries = scan_library_originals(kind, lib, db)
    for entry in entries:
        try:
            os.remove(entry["path"])
        except OSError:
            pass
        originals_dir = os.path.dirname(entry["path"])
        try:
            if not os.listdir(originals_dir):
                os.rmdir(originals_dir)
        except OSError:
            pass
