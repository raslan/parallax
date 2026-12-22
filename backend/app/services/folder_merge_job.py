"""The queued merge of two folders on different mounts, which has to copy. A group (a media file
and what goes with it) is copied whole, groups are recorded in batches, and only then do their
originals go."""

import contextlib
import json
import logging
import os
from collections.abc import Callable
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from app import database
from app.models.job import Job, JobStatus
from app.models.library_folder import LibraryFolder
from app.services import folder_merge, folder_ops
from app.services.common import (
    apply_lock,
    arm_cancel,
    clear_cancel,
    enter_scan_guard,
    fail_job,
    log,
    now,
    should_cancel,
)
from app.services.folder_busy import LIBRARIES, overlaps
from app.services.folder_journal import job_settings
from app.services.library_folders import Kind, folder_key

logger = logging.getLogger(__name__)

# How much is copied before the records follow and the originals go.
BATCH_FILES = 200
BATCH_BYTES = 1 << 30

Moves = list[tuple[str, str]]


def _record(
    db: Session,
    merge: folder_ops.Merge,
    unsaved: Moves,
    groups: list[Moves],
    drop: Callable[[list[Moves]], None],
) -> tuple[bool, Moves]:
    """Record the copies of `groups`, or take them away again. Returns whether both databases
    saved, and the moves the journal carries. `drop` deletes originals. Call under
    `apply_lock`."""
    moves = [move for group in groups for move in group]
    pending = [*unsaved, *moves]
    try:
        folder_merge.sync_dirs((new for _, new in moves), merge.dst)
        records = merge.records(pending, {})
        folder_ops.write_journal(db, records)
        return folder_ops.commit_moves(db, records), pending
    except folder_ops.ObservatoryNotSaved:
        drop(groups)
        raise
    except BaseException:
        db.rollback()
        folder_merge.remove_copies(new for _, new in moves)
        if unsaved:
            folder_ops.write_journal(db, merge.records(unsaved, {}))
        else:
            folder_ops.clear_journal(db)
        raise


@dataclass
class _Batch:
    """Copied groups waiting for one write of their records."""

    db: Session
    job_id: int
    merge: folder_ops.Merge
    groups: list[Moves] = field(default_factory=list)
    files: int = 0
    size: int = 0
    unsaved: Moves = field(default_factory=list)  # moves a kept journal still has to carry
    # Each source's (size, mtime) from before its copy.
    stamps: dict[str, tuple[int, int]] = field(default_factory=dict)

    def add(self, group: Moves, stamps: dict[str, tuple[int, int]]) -> None:
        self.stamps |= stamps
        self.groups.append(group)
        self.files += len(group)
        self.size += sum(size for size, _ in stamps.values())
        if self.files >= BATCH_FILES or self.size >= BATCH_BYTES:
            self.flush()

    def flush(self) -> None:
        groups, self.groups, self.files, self.size = self.groups, [], 0, 0
        if not groups:
            return
        with apply_lock:
            saved, pending = _record(self.db, self.merge, self.unsaved, groups, self._drop)
            if saved:
                folder_ops.clear_journal(self.db)
        self.unsaved = [] if saved else pending
        self._drop(groups)

    def _drop(self, groups: list[Moves]) -> None:
        for path in folder_merge.remove_originals(groups, self.stamps):
            name = os.path.basename(path)
            message = f"Kept {name} and what goes with it: it changed while it was copied"
            log(self.db, self.job_id, message, "warning")


def _settle(db: Session, job: Job, merge: folder_ops.Merge, complete: bool) -> None:
    """Remove the folders a copy merge emptied and move the data that names them."""
    db.rollback()
    moved = [
        (old, new)
        for old, new in merge.plan.moves
        if not os.path.lexists(old) and os.path.lexists(new)
    ]
    job.processed_files = len(moved)
    job.progress = 100 * len(moved) / max(1, job.total_files)
    db.commit()
    if not (moved or complete):
        return
    with apply_lock:
        folder_ops.write_journal(db, merge.records(moved, merge.plan.folders))
        removed = folder_merge.remove_emptied(merge.plan.folders, complete, [])
        records = merge.records(moved, removed)
        folder_ops.write_journal(db, records)
        # The batches already dropped the stubs; here the moved stars sit at the targets.
        if folder_ops.commit_moves(db, records, stubs=False):
            folder_ops.clear_journal(db)


def _copy_files(db: Session, job: Job, merge: folder_ops.Merge) -> bool:
    """Move group by group across mounts. False when cancelled part way."""
    job.total_files = len(merge.plan.moves)
    batch = _Batch(db, job.id, merge)
    copied, cancelled, complete = 0, False, False
    try:
        try:
            for group in merge.plan.groups:
                if should_cancel(job.id):
                    cancelled = True
                    break
                job.current_file = os.path.basename(group[0][0])
                db.commit()
                stamps = folder_merge.copy_group(group, folder_merge.temp_name(job.id))
                batch.add(group, stamps)
                copied += len(group)
                job.processed_files, job.progress = copied, 100 * copied / job.total_files
                db.commit()
        finally:
            batch.flush()
        complete = not cancelled
    finally:
        _settle(db, job, merge, complete)
    return complete


def _libraries_at(db: Session, paths: list[str]) -> list[tuple[Kind, int]]:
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
        raise folder_ops.missing()
    with apply_lock:
        folder_ops.require_settled(db)
        merge = folder_ops.planned_merge(db, folder.path, data["source"], data["dest"])
        folder_ops.ensure_idle(db, [merge.src, merge.dst], own=job.id, statuses=[JobStatus.RUNNING])
    # Says temp copies may be lying about, for `recover` to remove after a stop.
    job.settings = json.dumps(data | {"copying": True})
    db.commit()
    try:
        with contextlib.ExitStack() as scans:
            for kind, library_id in _libraries_at(db, [merge.src, merge.dst]):
                enter_scan_guard(scans, db, job, kind, library_id)
            complete = _copy_files(db, job, merge)
    finally:
        db.rollback()
        job.settings = json.dumps(data)
        db.commit()
    if complete:
        job.status, job.progress = JobStatus.COMPLETED, 100.0
    else:
        job.status, job.error = JobStatus.CANCELLED, "Cancelled by user"
    job.current_file, job.finished_at = "", now()
    db.commit()
    log(db, job.id, f"Moved {job.processed_files} of {job.total_files} files")


def run_merge_job(job_id: int) -> None:
    """The queued merge: settings {folder_id, source, dest}."""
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
        before = folder_ops.library_paths(db)
        try:
            _merge_job(db, job)
        except Exception as e:
            logger.exception("Folder merge job %s failed", job_id)
            fail_job(db, job, e)
            log(db, job_id, str(e), "error")
        finally:
            folder_ops.rewatch(before, folder_ops.library_paths(db))
    finally:
        clear_cancel(job_id)
        db.close()
