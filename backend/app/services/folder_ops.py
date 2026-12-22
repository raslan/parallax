"""Rename or merge a folder inside a library: the disk change and both databases, or neither."""

import contextlib
import json
import logging
import os
import unicodedata
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field, fields
from functools import partial

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import database, observatory_db
from app.models.job import Job, JobStatus, JobType
from app.models.library_folder import LibraryFolder
from app.models.settings import Setting, set_setting
from app.observatory_db import ObsSession
from app.services import folder_journal, folder_merge, fs_watcher, show_health
from app.services.common import (
    apply_lock,
    arm_cancel,
    clear_cancel,
    enter_scan_guard,
    fail_job,
    is_ignored_dir,
    log,
    now,
    request_cancel,
    should_cancel,
)
from app.services.folder_busy import LIBRARIES, is_busy, job_settings, overlaps
from app.services.folder_journal import JOURNAL_KEY
from app.services.folder_merge import MergePlan, OverlappingMerge, plan_merge
from app.services.folder_paths import PathMap, repath_main
from app.services.library_folders import Kind, folder_key
from app.services.observatory_repath import repath_observatory
from app.services.organize_files import _validate_name
from app.services.sandbox_common import SandboxError, resolve_inside

logger = logging.getLogger(__name__)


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


def ensure_idle(
    db: Session,
    paths: Sequence[str],
    own: int | None = None,
    statuses: Sequence[str] = (JobStatus.PENDING, JobStatus.RUNNING),
) -> None:
    """Refuse (409) while a job, download or show is working at, above or below `paths`.
    A job asking passes its `own` id, and only RUNNING: what waits behind it is not working."""
    if is_busy(db, paths, Job.status.in_(statuses) & (Job.id != (own or 0))):
        raise FolderOpError(409, "folder_busy", "Something is working in this folder. Wait for it.")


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
    models = (LibraryFolder, *(model for _, model, _ in LIBRARIES))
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
        for _, model, _ in LIBRARIES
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
    models = (LibraryFolder, *(model for _, model, _ in LIBRARIES))
    for root in {os.path.normpath(p) for model in models for (p,) in db.query(model.path)}:
        real = os.path.realpath(root)
        if _within(real, src_real):
            if not (_within(root, src) or _within(root, src_real)):
                dirs[root] = dst_real + real[len(src_real) :]
        elif _within(src_real, real):
            old = os.path.join(root, os.path.relpath(src_real, real))
            dirs[old] = os.path.join(root, os.path.relpath(dst_real, real))
    return PathMap(dirs=dirs)


def _os_error(e: OSError) -> FolderOpError:
    return FolderOpError(400, "os_error", e.strerror or str(e))


@contextlib.contextmanager
def _os_errors():
    try:
        yield
    except OSError as e:
        raise _os_error(e) from e


def _undo(undo: folder_merge.Undo) -> bool:
    whole = True
    for step in reversed(undo):
        try:
            step()
        except OSError:
            logger.exception("Could not put a folder change back")
            whole = False
    return whole


def _change(
    db: Session,
    planned: PathMap,
    disk: Callable[[folder_merge.Undo], PathMap],
    unfinished: FolderOpError | None = None,
) -> None:
    """Journal `planned`, run `disk` and record what it did; on failure the disk goes back.
    `unfinished` is raised when it cannot, unless the change then counts as done."""
    write_journal(db, planned)
    undo: folder_merge.Undo = []
    try:
        moves = disk(undo)
        if moves != planned:
            write_journal(db, moves)
        saved = commit_moves(db, moves)
    except ObservatoryNotSaved:
        raise
    except BaseException as e:
        db.rollback()
        if not _undo(undo):
            _roll_forward(db, e)
            if unfinished:
                raise unfinished from e
            return
        clear_journal(db)
        if isinstance(e, OSError):
            raise _os_error(e) from e
        if isinstance(e, IntegrityError):
            raise FolderOpError(409, "folder_exists", "That name is already taken") from e
        raise
    if saved:
        clear_journal(db)


def _move(db: Session, src: str, dst: str) -> None:
    moves = _moves(db, src, dst)

    def disk(undo: folder_merge.Undo) -> PathMap:
        os.rename(src, dst)
        undo.append(partial(os.rename, dst, src))
        return moves

    _change(db, moves, disk)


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
    return {(kind, i): p for kind, model, _ in LIBRARIES for i, p in db.query(model.id, model.path)}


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


def _require_settled(db: Session) -> None:
    """Finish an earlier change, or refuse: a new journal must not replace an unfinished one."""
    recover(db)
    if pending := _journal(db):
        raise FolderOpError(
            409,
            "folder_busy",
            "The last folder change is done, but Observatory's data cannot be saved yet (it is "
            "from a newer version, or could not be written). Folders can be changed once it is."
            if "committed" in job_settings(pending.value)
            else "An earlier folder change is unfinished. If its drive is disconnected, "
            "reconnect it, then restart Parallax.",
        )


def _rename(db: Session, root: str, rel: str, name: str) -> str:
    _require_settled(db)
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


@dataclass(frozen=True)
class _Merge:
    """A planned merge, and every spelling the records under it may use."""

    plan: MergePlan
    src: str
    dst: str
    links: frozenset[str] = field(default_factory=frozenset)  # moved symlinks to a directory
    # (a stored spelling, the source folder it spells, the destination spelled the same way)
    spellings: tuple[tuple[str, str, str], ...] = ()

    def _spelled(self, moves: Iterable[tuple[str, str]]) -> dict[str, str]:
        moves = list(moves)
        return {
            alias + old[len(sub) :]: dest + new[len(self.dst) :]
            for alias, sub, dest in self.spellings
            for old, new in moves
            if _within(old, sub)
        }

    def records(self, moved: Sequence[tuple[str, str]], removed: dict[str, str]) -> PathMap:
        """What the records must follow: the `moved` files and the `removed` folders."""
        return PathMap(
            dirs=self._spelled(m for m in moved if m[0] in self.links),
            files=self._spelled(m for m in moved if m[0] not in self.links),
            folders=self._spelled(removed.items()),
            fresh=frozenset(
                dest + new[len(self.dst) :]
                for _, _, dest in self.spellings
                for new in self.plan.fresh
            ),
        )


def _spellings(db: Session, src: str, dst: str) -> tuple[tuple[str, str, str], ...]:
    src_real, dst_real = os.path.realpath(src), os.path.realpath(dst)
    found = [(src, src, dst), (src_real, src, dst_real)]
    models = (LibraryFolder, *(model for _, model, _ in LIBRARIES))
    for root in {os.path.normpath(p) for model in models for (p,) in db.query(model.path)}:
        real = os.path.realpath(root)
        if _within(real, src_real):
            if not (_within(root, src) or _within(root, src_real)):
                found.append((root, src + real[len(src_real) :], dst_real))
        elif _within(src_real, real):
            alias = os.path.normpath(os.path.join(root, os.path.relpath(src_real, real)))
            dest = dst_real
            if _within(dst_real, real):
                dest = os.path.normpath(os.path.join(root, os.path.relpath(dst_real, real)))
            found.append((alias, src, dest))
    return tuple(dict.fromkeys(found))


def _check_roots(db: Session, merge: _Merge) -> None:
    """Library paths are unique, so two landing on one would leave the records unsaveable."""
    gone = PathMap(dirs=merge.records([], merge.plan.folders).folders)
    for model in (LibraryFolder, *(model for _, model, _ in LIBRARIES)):
        paths = [p for (p,) in db.query(model.path)]
        if len({gone.apply(p) or p for p in paths}) < len(paths):
            raise FolderOpError(
                409,
                "folder_exists",
                "Both folders hold a library of their own, so they cannot be merged.",
            )


def _ends(root: str, source: str, dest: str) -> tuple[str, str]:
    if not source.strip("/"):
        raise _invalid("The top folder cannot be merged into another")
    src = disk_dir(root, source)
    dst = os.path.normpath(disk_dir(root, dest))
    if not os.path.isdir(dst):
        raise _missing()
    if _within(dst, src):
        raise _invalid("A folder cannot be merged into itself")
    return src, dst


def _plan(db: Session, root: str, source: str, dest: str) -> _Merge:
    src, dst = _ends(root, source, dest)
    try:
        plan = plan_merge(src, dst)
    except OverlappingMerge as e:
        raise _invalid(
            "A subfolder has the same name as a folder being merged. Rename the subfolder first."
        ) from e
    links = frozenset(old for old, _ in plan.moves if os.path.islink(old) and os.path.isdir(old))
    merge = _Merge(plan, src, dst, links, _spellings(db, src, dst))
    _check_roots(db, merge)
    return merge


def _merge_now(db: Session, merge: _Merge) -> None:
    plan = merge.plan

    def disk(undo: folder_merge.Undo) -> PathMap:
        for old, new in plan.moves:
            folder_merge.move_file(old, new, undo)
        return merge.records(plan.moves, folder_merge.remove_emptied(plan.folders, True, undo))

    unfinished = FolderOpError(
        500,
        "merge_unfinished",
        "The merge failed and not everything could be moved back, so some files are now in the "
        "destination folder.",
    )
    _change(db, merge.records(plan.moves, plan.folders), disk, unfinished)


def preview_merge(db: Session, folder: LibraryFolder, source: str, dest: str) -> MergePlan:
    with _os_errors():
        return _plan(db, folder.path, source, dest).plan


def merge_folders(db: Session, folder: LibraryFolder, source: str, dest: str) -> MergePlan:
    """Merge `source` into `dest` now. A plan that has to copy is returned with nothing done."""
    root = folder.path
    before = _library_paths(db)
    try:
        with _os_errors(), apply_lock:
            _require_settled(db)
            merge = _plan(db, root, source, dest)
            ensure_idle(db, [merge.src, merge.dst])
            if not merge.plan.copies:
                _merge_now(db, merge)
    finally:
        _rewatch(before, _library_paths(db))
    return merge.plan


def queue_merge(db: Session, folder: LibraryFolder, source: str, dest: str) -> int:
    """The id of a new pending job that runs a merge which has to copy."""
    with _os_errors(), apply_lock:
        src, dst = _ends(folder.path, source, dest)
        ensure_idle(db, [src, dst])
        # As spelled on disk, which is what the busy check of another change compares.
        source, dest = (os.path.relpath(end, folder.path) for end in (src, dst))
        settings = {"folder_id": folder.id, "source": source, "dest": "" if dest == "." else dest}
        text = json.dumps(settings)
        job = Job(type=JobType.FOLDER_MERGE, status=JobStatus.PENDING, settings=text)
        db.add(job)
        db.commit()
        return job.id


def cancel_merges(db: Session, folder_id: int) -> None:
    """Stop the merges of a library folder that is being removed."""
    from app.queue import cancel_pending

    active = Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING])
    for job in db.query(Job).filter(Job.type == JobType.FOLDER_MERGE, active):
        if job_settings(job.settings).get("folder_id") != folder_id:
            continue
        if job.status == JobStatus.RUNNING:
            request_cancel(job.id)
        else:
            cancel_pending(job.id)
            job.status, job.finished_at = JobStatus.CANCELLED, now()
            job.error = "The library folder was removed"
    db.commit()


def _record_copy(
    db: Session, merge: _Merge, unsaved: list[tuple[str, str]], move: tuple[str, str]
) -> list[tuple[str, str]]:
    """Point the records at a finished copy, then delete the original. Returns the moves a kept
    journal still has to carry, which the next journal must not drop."""
    old, new = move
    pending = [*unsaved, move]
    records = merge.records(pending, {})
    try:
        write_journal(db, records)
        saved = commit_moves(db, records)
    except ObservatoryNotSaved:
        os.remove(old)
        raise
    except BaseException:
        db.rollback()
        os.remove(new)
        if unsaved:
            write_journal(db, merge.records(unsaved, {}))
        else:
            clear_journal(db)
        raise
    if saved:
        clear_journal(db)
    os.remove(old)
    return [] if saved else pending


def _settle(db: Session, merge: _Merge, complete: bool) -> None:
    """Remove the folders a copy merge emptied and move the data that names them."""
    db.rollback()
    moved = [
        (old, new)
        for old, new in merge.plan.moves
        if not os.path.lexists(old) and os.path.lexists(new)
    ]
    if not (moved or complete):
        return
    with apply_lock:
        write_journal(db, merge.records(moved, merge.plan.folders))
        removed = folder_merge.remove_emptied(merge.plan.folders, complete, [])
        records = merge.records(moved, removed)
        write_journal(db, records)
        if commit_moves(db, records):
            clear_journal(db)


def _copy_files(db: Session, job: Job, merge: _Merge) -> bool:
    """Move file by file across mounts. False when cancelled part way."""
    moves = merge.plan.moves
    job.total_files = len(moves)
    unsaved: list[tuple[str, str]] = []
    complete = False
    try:
        for done, (old, new) in enumerate(moves, 1):
            if should_cancel(job.id):
                break
            job.current_file = os.path.basename(old)
            db.commit()
            folder_merge.copy_file(old, new, f".transcoding-merge-{job.id}")
            with apply_lock:
                unsaved = _record_copy(db, merge, unsaved, (old, new))
            job.processed_files, job.progress = done, 100 * done / len(moves)
            db.commit()
        else:
            complete = True
    finally:
        _settle(db, merge, complete)
    return complete


def _libraries_at(db: Session, paths: Sequence[str]) -> list[tuple[Kind, int]]:
    keys = [folder_key(p) for p in paths]
    return [
        (kind, i)
        for kind, model, _ in LIBRARIES
        for i, p in db.query(model.id, model.path)
        if overlaps(p, keys)
    ]


def _merge_job(db: Session, job: Job) -> None:
    data = job_settings(job.settings)
    folder = db.get(LibraryFolder, data.get("folder_id"))
    if folder is None or folder.removed_at is not None:
        raise _missing()
    with apply_lock:
        _require_settled(db)
        merge = _plan(db, folder.path, data["source"], data["dest"])
        ensure_idle(db, [merge.src, merge.dst], own=job.id, statuses=[JobStatus.RUNNING])
    with contextlib.ExitStack() as scans:
        for kind, library_id in _libraries_at(db, [merge.src, merge.dst]):
            enter_scan_guard(scans, db, job, kind, library_id)
        complete = _copy_files(db, job, merge)
    if complete:
        job.status, job.progress = JobStatus.COMPLETED, 100.0
    else:
        job.status, job.error = JobStatus.CANCELLED, "Cancelled by user"
    job.current_file, job.finished_at = "", now()
    db.commit()
    log(db, job.id, f"Moved {job.processed_files} of {job.total_files} files")


def run_merge_job(job_id: int) -> None:
    """The queued merge of two folders on different mounts: settings {folder_id, source, dest}."""
    db = database.SessionLocal()
    try:
        started = (
            db.query(Job)
            .filter(Job.id == job_id, Job.status == JobStatus.PENDING)
            .update({"status": JobStatus.RUNNING, "started_at": now()})
        )
        db.commit()
        if not started:
            return
        arm_cancel(job_id)
        job = db.get_one(Job, job_id)
        before = _library_paths(db)
        try:
            _merge_job(db, job)
        except Exception as e:
            logger.exception("Folder merge job %s failed", job_id)
            fail_job(db, job, e)
            log(db, job_id, str(e), "error")
        finally:
            _rewatch(before, _library_paths(db))
    finally:
        clear_cancel(job_id)
        db.close()
