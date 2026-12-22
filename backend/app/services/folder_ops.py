"""Rename a folder inside a library: the disk change and both databases, or neither."""

import json
import logging
import os
import unicodedata
from collections.abc import Sequence
from dataclasses import fields

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from app import observatory_db
from app.models.audio_library import AudioLibrary
from app.models.download import Download, DownloadStatus
from app.models.gallery_download import GalleryDownload, GalleryDownloadStatus
from app.models.image_library import ImageLibrary
from app.models.job import (
    AUDIO_LIBRARY_JOB_TYPES,
    IMAGE_LIBRARY_JOB_TYPES,
    Job,
    JobStatus,
    JobType,
    video_library_job_filter,
)
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.settings import Setting, set_setting
from app.models.show import Show
from app.observatory_db import ObsSession
from app.services import folder_journal, fs_watcher, show_health, show_sync
from app.services.common import apply_lock, is_ignored_dir
from app.services.folder_journal import JOURNAL_KEY
from app.services.folder_paths import PathMap, repath_main
from app.services.library_folders import Kind, folder_key
from app.services.observatory_repath import repath_observatory
from app.services.organize_files import _validate_name
from app.services.sandbox_common import SandboxError, resolve_inside

logger = logging.getLogger(__name__)

_LIBRARIES: tuple[
    tuple[Kind, type[Library] | type[ImageLibrary] | type[AudioLibrary], ColumnElement[bool]], ...
] = (
    ("video", Library, video_library_job_filter()),
    ("image", ImageLibrary, Job.type.in_(IMAGE_LIBRARY_JOB_TYPES)),
    ("audio", AudioLibrary, Job.type.in_(AUDIO_LIBRARY_JOB_TYPES)),
)


class FolderOpError(Exception):
    """A refused or unfinished folder change. The message is user-facing."""

    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code


class ObservatoryNotSaved(FolderOpError):
    """The main database is committed and Observatory is not: never undo, only roll forward."""

    def __init__(self):
        super().__init__(
            500,
            "observatory_failed",
            "The folder was changed, but its Observatory favorites and names could not be "
            "saved. Restart Parallax to finish.",
        )


def _invalid(message: str) -> FolderOpError:
    return FolderOpError(400, "invalid", message)


def _missing() -> FolderOpError:
    return FolderOpError(404, "not_found", "That folder does not exist")


def _entry(parent: str, name: str) -> str:
    """The name on disk that `name` means, whichever Unicode form either one uses."""
    try:
        names = os.listdir(parent)
    except (FileNotFoundError, NotADirectoryError) as e:
        raise _missing() from e
    if name in names:
        return name
    wanted = unicodedata.normalize("NFC", name)
    for found in names:
        if unicodedata.normalize("NFC", found) == wanted:
            return found
    raise _missing()


def disk_dir(root: str, rel: str) -> str:
    """The existing folder `rel` names under `root`, spelled as on disk; never through a link."""
    path = root
    for part in filter(None, rel.split("/")):
        if is_ignored_dir(part):
            raise _invalid("That folder cannot be changed")
        path = os.path.join(path, _entry(path, part))
        if os.path.islink(path):
            raise _invalid("Links cannot be changed")
        if not os.path.isdir(path):
            raise _missing()
    try:
        resolve_inside(root, path)
    except SandboxError as e:
        raise _invalid(str(e)) from e
    return path


def _overlaps(path: str, keys: Sequence[str]) -> bool:
    key = folder_key(path)
    return any(key.startswith(k) or k.startswith(key) for k in keys)


def _job_settings(text: str | None) -> dict:
    try:
        data = json.loads(text or "")
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _job_paths(db: Session, job_type: str, data: dict) -> list[str]:
    """The paths a job's settings name, for the jobs that belong to no library."""
    if job_type == JobType.OBSERVATORY_PEAKS:
        # Its `library_id` is a library folder's, and its `folder` is relative to that.
        folder = db.query(LibraryFolder).filter(LibraryFolder.id == data.get("library_id")).first()
        return [os.path.join(folder.path, data.get("folder") or "")] if folder else []
    results = data.get("results") or []
    rows = [
        *(data.get("items") or []),
        *(results.values() if isinstance(results, dict) else results),
    ]
    paths = [data.get("path"), *(data.get("video_paths") or [])]
    paths += [row.get("video_path") for row in rows if isinstance(row, dict)]
    return [p for p in paths if isinstance(p, str) and p]


def _job_on(db: Session, keys: Sequence[str]) -> bool:
    active = Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING])
    jobs = db.query(Job.type, Job.library_id, Job.settings).filter(active)
    for job_type, library_id, text in jobs:
        data = _job_settings(text)
        # A selection can span libraries. Only a folder inside counts: its parent is not in use.
        if any(folder_key(f).startswith(k) for f in data.get("folders", ()) for k in keys):
            return True
        if library_id is None and any(_overlaps(p, keys) for p in _job_paths(db, job_type, data)):
            return True
    return False


def ensure_idle(db: Session, paths: Sequence[str]) -> None:
    """Refuse (409) while a job, download or show is working at, above or below `paths`."""
    keys = [folder_key(p) for p in paths]
    busy = FolderOpError(409, "folder_busy", "Something is working in this folder. Wait for it.")
    active = [JobStatus.PENDING, JobStatus.RUNNING]
    if _job_on(db, keys):
        raise busy
    for _, model, job_types in _LIBRARIES:
        ids = [i for i, p in db.query(model.id, model.path) if _overlaps(p, keys)]
        if (
            db.query(Job.id)
            .filter(Job.library_id.in_(ids), Job.status.in_(active), job_types)
            .first()
        ):
            raise busy
    for model, status in ((Download, DownloadStatus), (GalleryDownload, GalleryDownloadStatus)):
        rows = db.query(model.output_dir).filter(model.status.in_([status.PENDING, status.RUNNING]))
        if any(_overlaps(d, keys) for (d,) in rows):
            raise busy
    for show_id, folder in db.query(Show.id, Show.folder):
        working = show_sync.sync_active(show_id) or show_health.locked(show_id)
        if working and _overlaps(folder, keys):
            raise busy


def _dump(moves: PathMap) -> dict:
    data = {f.name: getattr(moves, f.name) for f in fields(moves)}
    return data | {"fresh": sorted(moves.fresh)}


def write_journal(db: Session, moves: PathMap) -> None:
    """Commit what is about to move, so a stop in the middle can be finished at start."""
    set_setting(db, JOURNAL_KEY, json.dumps(_dump(moves)))


def read_journal(value: str) -> PathMap:
    data = json.loads(value)
    maps = {name: dict(data.get(name, {})) for name in ("dirs", "files", "folders")}
    return PathMap(**maps, fresh=frozenset(data.get("fresh", ())))


def clear_journal(db: Session) -> None:
    db.query(Setting).filter(Setting.key == JOURNAL_KEY).delete()
    db.commit()


def _journal(db: Session) -> Setting | None:
    return db.get(Setting, JOURNAL_KEY, populate_existing=True)


def _folders(db: Session) -> list[tuple[int, str]]:
    return [(i, p) for i, p in db.query(LibraryFolder.id, LibraryFolder.path)]


def _mark_committed(db: Session, moves: PathMap, folders: list[tuple[int, str]]) -> None:
    """Goes in the same transaction as the re-pathing. Keeps the folder paths from before the
    move, which Observatory still needs."""
    if setting := _journal(db):
        setting.value = json.dumps(_dump(moves) | {"committed": folders})


def _repath_obs(obs: Session, folders: Sequence[tuple[int, str]], moves: PathMap) -> bool:
    if observatory_db.newer_schema:
        return False
    repath_observatory(obs, folders, moves)
    return True


def commit_moves(db: Session, moves: PathMap) -> bool:
    """Re-path and commit the main database, then Observatory. Safe to run twice. False when
    Observatory is from a newer version and was left alone: keep the journal then."""
    folders = _folders(db)
    with ObsSession() as obs:
        repath_main(db, moves)
        saved = _repath_obs(obs, folders, moves)
        _mark_committed(db, moves, folders)
        db.commit()
        try:
            obs.commit()
        except Exception as e:
            raise ObservatoryNotSaved from e
    return saved


def _listed(path: str) -> bool:
    """Whether the parent lists exactly this name, which a case-blind filesystem cannot fake."""
    parent, name = os.path.split(path)
    try:
        return name in os.listdir(parent)
    except (FileNotFoundError, NotADirectoryError):
        return False


def _still_there(old: str, new: str) -> bool:
    # A link into the moved folder stays listed and now dangles: it did not stay where it was.
    dangling = os.path.islink(old) and not os.path.exists(old) and not os.path.islink(new)
    return _listed(old) and not dangling


def _moved_part(moves: PathMap) -> PathMap:
    def moved(entries):
        return {o: n for o, n in entries.items() if _listed(n) and not _still_there(o, n)}

    return PathMap(moved(moves.dirs), moved(moves.files), moved(moves.folders), moves.fresh)


def _library_roots(db: Session) -> list[str]:
    models = (LibraryFolder, *(model for _, model, _ in _LIBRARIES))
    return [p for model in models for (p,) in db.query(model.path)]


def _root_reachable(path: str, roots: Sequence[str]) -> bool:
    """Whether the nearest library root above `path` has content: an unmounted drive leaves its
    mount point empty or missing."""
    key = folder_key(path)
    above = [r for r in roots if folder_key(r) != key and key.startswith(folder_key(r))]
    return bool(above) and show_health.folder_usable(max(above, key=lambda r: len(folder_key(r))))


def _discard_unmoved(db: Session, moves: PathMap) -> None:
    """Drop what never moved, or what has since left the disk; wait for an unmounted drive."""
    roots = _library_roots(db)

    def left(entries):
        return {
            old: new
            for old, new in entries.items()
            if _still_there(old, new)
            or _listed(new)
            or not (_root_reachable(old, roots) or _root_reachable(new, roots))
        }

    rest = PathMap(left(moves.dirs), left(moves.files), left(moves.folders), moves.fresh)
    planned = {**rest.dirs, **rest.files, **rest.folders}
    if all(_still_there(old, new) for old, new in planned.items()):
        clear_journal(db)
    elif rest != moves:
        write_journal(db, rest)


def library_folder_paths(db: Session, folder: LibraryFolder) -> list[str]:
    """The folder's own path and its libraries', which can be spelled differently."""
    return [folder.path] + [
        p
        for _, model, _ in _LIBRARIES
        for (p,) in db.query(model.path).filter(model.folder_id == folder.id)
    ]


def drop_journal_touching(db: Session, paths: list[str]) -> None:
    """Removing a library folder is the way out of a change that cannot be finished."""
    with apply_lock:
        if folder_journal.touches(db, paths):
            clear_journal(db)


def _finish(db: Session, value: str) -> None:
    moves = read_journal(value)
    folders = json.loads(value).get("committed")
    if folders is None:
        moved = _moved_part(moves)
        if not (moved.dirs or moved.files or moved.folders):
            _discard_unmoved(db, moves)
            return
        moves, folders = moved, _folders(db)
        repath_main(db, moves)
        _mark_committed(db, moves, folders)
        db.commit()
    with ObsSession() as obs:
        saved = _repath_obs(obs, folders, moves)
        obs.commit()
    if saved:
        clear_journal(db)


def recover(db: Session) -> None:
    """Finish a folder change a stop or failure interrupted, or forget one that never started.
    Never raises: it runs before the app is up."""
    try:
        setting = _journal(db)
        if setting is None:
            return
        try:
            read_journal(setting.value)
        except (ValueError, TypeError, AttributeError):
            logger.exception("Dropping an unreadable folder change journal")
            clear_journal(db)
            return
        _finish(db, setting.value)
    except IntegrityError:
        logger.exception(
            "Could not finish an interrupted folder change. If this repeats, remove the library "
            "folder and add it again."
        )
        db.rollback()
    except Exception:
        logger.exception("Could not finish an interrupted folder change")
        db.rollback()


def _within(path: str, parent: str) -> bool:
    return path == parent or path.startswith(parent.rstrip("/") + "/")


def _moves(db: Session, src: str, dst: str) -> PathMap:
    """The rename under every stored spelling: a library may reach the folder through a link."""
    src_real = os.path.realpath(src)
    dst_real = os.path.join(os.path.dirname(src_real), os.path.basename(dst))
    dirs = {src: dst, src_real: dst_real}
    models = (LibraryFolder, *(model for _, model, _ in _LIBRARIES))
    for root in {os.path.normpath(p) for model in models for (p,) in db.query(model.path)}:
        real = os.path.realpath(root)
        if _within(real, src_real):
            if not (_within(root, src) or _within(root, src_real)):
                dirs[root] = dst_real + real[len(src_real) :]
        elif _within(src_real, real):
            old = os.path.join(root, os.path.relpath(src_real, real))
            dirs[old] = os.path.join(root, os.path.relpath(dst_real, real))
    return PathMap(dirs=dirs)


def _move(db: Session, src: str, dst: str) -> None:
    moves = _moves(db, src, dst)
    write_journal(db, moves)
    try:
        os.rename(src, dst)
    except OSError as e:
        clear_journal(db)
        raise FolderOpError(400, "os_error", e.strerror or str(e)) from e
    try:
        saved = commit_moves(db, moves)
    except ObservatoryNotSaved:
        raise
    except BaseException as e:
        db.rollback()
        try:
            os.rename(dst, src)
        except OSError:
            logger.exception("Could not put the folder back; keeping the change")
            _roll_forward(db, e)
            return
        clear_journal(db)
        if isinstance(e, IntegrityError):
            raise FolderOpError(409, "folder_exists", "That name is already taken") from e
        raise
    if saved:
        clear_journal(db)


def _roll_forward(db: Session, cause: BaseException) -> None:
    """The disk could not be put back, so the records follow it instead."""
    recover(db)
    setting = _journal(db)
    if setting is None:
        return
    if "committed" in json.loads(setting.value):
        raise ObservatoryNotSaved from cause
    raise cause


def _library_paths(db: Session) -> dict[tuple[Kind, int], str]:
    return {
        (kind, i): p for kind, model, _ in _LIBRARIES for i, p in db.query(model.id, model.path)
    }


def _rewatch(before: dict[tuple[Kind, int], str], after: dict[tuple[Kind, int], str]) -> None:
    for (kind, library_id), path in after.items():
        if before.get((kind, library_id)) != path:
            fs_watcher.unwatch_library(library_id, kind=kind)
            fs_watcher.watch_library(library_id, path, kind=kind)


def retry_pending(db: Session) -> None:
    """Try an unfinished change again, for the watcher: its drive may be back."""
    with apply_lock:
        if _journal(db) is None:
            return
        before = _library_paths(db)
        recover(db)
    _rewatch(before, _library_paths(db))


def _rename(db: Session, root: str, rel: str, name: str) -> str:
    recover(db)
    if pending := _journal(db):
        raise FolderOpError(
            409,
            "folder_busy",
            "The last folder change is done, but Observatory's data cannot be saved yet (it is "
            "from a newer version, or could not be written). Folders can be renamed once it is."
            if "committed" in _job_settings(pending.value)
            else "An earlier folder change is unfinished. If its drive is disconnected, "
            "reconnect it, then restart Parallax.",
        )
    if not rel.strip("/"):
        raise _invalid("The top folder cannot be renamed")
    src = disk_dir(root, rel)
    try:
        name = _validate_name(name)
    except SandboxError as e:
        raise _invalid(str(e)) from e
    if is_ignored_dir(name):
        raise _invalid("That name is reserved")
    dst = os.path.join(os.path.dirname(src), name)
    if dst != src:
        if os.path.islink(dst) or (os.path.lexists(dst) and not os.path.samefile(src, dst)):
            raise FolderOpError(409, "folder_exists", "That name is already taken")
        ensure_idle(db, [src])
        _move(db, src, dst)
    return dst


def rename_folder(db: Session, folder: LibraryFolder, rel: str, name: str) -> str:
    """Rename the folder at `rel` inside `folder`, keeping its records; returns the new `rel`."""
    root = folder.path
    before = _library_paths(db)
    try:
        with apply_lock:
            dst = _rename(db, root, rel, name)
    except PermissionError as e:
        raise FolderOpError(400, "os_error", e.strerror or str(e)) from e
    finally:
        _rewatch(before, _library_paths(db))
    return os.path.relpath(dst, root)
