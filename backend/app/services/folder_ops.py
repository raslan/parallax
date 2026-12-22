"""Rename a folder inside a library: the disk change and both databases, or neither."""

import json
import logging
import os
import unicodedata
from collections.abc import Sequence
from dataclasses import fields

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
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
    video_library_job_filter,
)
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.settings import Setting, set_setting
from app.models.show import Show
from app.observatory_db import ObsSession
from app.services import fs_watcher, show_health, show_sync
from app.services.common import apply_lock, is_ignored_dir
from app.services.folder_paths import PathMap, repath_main
from app.services.library_folders import Kind, folder_key
from app.services.observatory_repath import repath_observatory
from app.services.organize_files import _validate_name
from app.services.sandbox_common import SandboxError, resolve_inside

logger = logging.getLogger(__name__)

JOURNAL_KEY = "folder_op_pending"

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


def ensure_idle(db: Session, paths: Sequence[str]) -> None:
    """Refuse (409) while a job, download or show is working at, above or below `paths`."""
    keys = [folder_key(p) for p in paths]
    busy = FolderOpError(409, "folder_busy", "Something is working in this folder. Wait for it.")
    active = [JobStatus.PENDING, JobStatus.RUNNING]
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


def write_journal(db: Session, moves: PathMap) -> None:
    """Commit what is about to move, so a stop in the middle can be finished at start."""
    data = {f.name: getattr(moves, f.name) for f in fields(moves)}
    set_setting(db, JOURNAL_KEY, json.dumps(data | {"fresh": sorted(moves.fresh)}))


def read_journal(value: str) -> PathMap:
    data = json.loads(value)
    return PathMap(**data | {"fresh": frozenset(data.get("fresh", ()))})


def clear_journal(db: Session) -> None:
    db.query(Setting).filter(Setting.key == JOURNAL_KEY).delete()
    db.commit()


def commit_moves(db: Session, moves: PathMap) -> None:
    """Re-path and commit the main database, then Observatory. Safe to run twice."""
    folders = [(i, p) for i, p in db.query(LibraryFolder.id, LibraryFolder.path)]
    with ObsSession() as obs:
        repath_main(db, moves)
        if not observatory_db.newer_schema:
            repath_observatory(obs, folders, moves)
        db.commit()
        try:
            obs.commit()
        except Exception as e:
            raise ObservatoryNotSaved from e


def _present(path: str) -> bool:
    """Whether the parent lists exactly this name, which a case-blind filesystem cannot fake."""
    parent, name = os.path.split(path)
    try:
        return name in os.listdir(parent)
    except (FileNotFoundError, NotADirectoryError):
        return False


def recover(db: Session) -> None:
    """Finish a folder change a stop or failure interrupted, or forget one that never started."""
    try:
        pending = db.get(Setting, JOURNAL_KEY)
        if pending is None:
            return
        moves = read_journal(pending.value)
        planned = {**moves.dirs, **moves.files}
        if any(_present(new) and not _present(old) for old, new in planned.items()):
            commit_moves(db, moves)
        clear_journal(db)
    except (SQLAlchemyError, OSError, ValueError, FolderOpError):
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
        commit_moves(db, moves)
    except ObservatoryNotSaved:
        raise
    except BaseException as e:
        db.rollback()
        # Should this fail too, the journal stays and `recover` rolls forward.
        os.rename(dst, src)
        clear_journal(db)
        if isinstance(e, IntegrityError):
            raise FolderOpError(409, "folder_exists", "That name is already taken") from e
        raise
    clear_journal(db)


def _library_paths(db: Session) -> dict[tuple[Kind, int], str]:
    return {
        (kind, i): p for kind, model, _ in _LIBRARIES for i, p in db.query(model.id, model.path)
    }


def _rewatch(before: dict[tuple[Kind, int], str], after: dict[tuple[Kind, int], str]) -> None:
    for (kind, library_id), path in after.items():
        if before.get((kind, library_id)) != path:
            fs_watcher.unwatch_library(library_id, kind=kind)
            fs_watcher.watch_library(library_id, path, kind=kind)


def rename_folder(db: Session, folder: LibraryFolder, rel: str, name: str) -> str:
    """Rename the folder at `rel` inside `folder`, keeping its records; returns the new `rel`."""
    root = folder.path
    with apply_lock:
        recover(db)
        if db.get(Setting, JOURNAL_KEY):
            raise FolderOpError(
                409, "folder_busy", "An earlier folder change is unfinished. Restart Parallax."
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
        before = _library_paths(db)
        if dst != src:
            if os.path.islink(dst) or (os.path.lexists(dst) and not os.path.samefile(src, dst)):
                raise FolderOpError(409, "folder_exists", "That name is already taken")
            ensure_idle(db, [src])
            _move(db, src, dst)
        after = _library_paths(db)
    _rewatch(before, after)
    return os.path.relpath(dst, root)
