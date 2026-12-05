"""The Observatory peaks job: one small batch per (root, folder), queued lazily by the first
request for any waveform in that folder. `Job.settings` is `{"root_id": N, "folder": "..."}`
(`""` is the root). The batch decodes every direct-child audio entry whose stored peaks are
absent or stale, one file at a time, committing progress after each. Peaks are stored with the
file's size and mtime at decode time and are stale when either differs. A decode failure stores a
`failed` marker for that file only (not retried until it changes) and the batch continues; a
cancel keeps what was already stored and marks the job CANCELLED; a vanished file stores nothing.
A second request while the batch is pending or running creates no second job.
"""

import json
import os
import threading
from dataclasses import dataclass

from app.database import SessionLocal
from app.models.job import Job, JobStatus, JobType
from app.models.observatory import ObsEntry, ObsPeaks
from app.observatory_db import ObsSession
from app.services import observatory_files as files
from app.services.common import arm_cancel, clear_cancel, fail_job, log, now, should_cancel
from app.services.observatory_peaks import (
    PeaksCancelled,
    compute_peaks,
    decode_timeout,
)
from app.services.observatory_roots import is_live, purge_if_removed
from app.services.sandbox_common import SandboxError

BUCKETS = 1024
# The queue has one global concurrency limit and no per-type cap; peaks read whole files (often
# over a NAS), so at most two decode at once however many workers are free. One batch is one lane.
_DECODE_SLOTS = threading.BoundedSemaphore(2)
_create_lock = threading.Lock()


@dataclass
class PeaksState:
    """`data` is set when peaks (or a failed marker) are ready; otherwise a batch job is active
    and `queue` carries the arguments to put it on the queue when this call created it."""

    data: bytes | None = None
    failed: bool = False
    queue: tuple[int, int, str] | None = None  # (job_id, root_id, folder)


def _active(db, root_id: int, folder: str) -> bool:
    for (settings,) in db.query(Job.settings).filter(
        Job.type == JobType.OBSERVATORY_PEAKS,
        Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING]),
    ):
        try:
            s = json.loads(settings or "{}")
        except ValueError:
            continue
        if s.get("root_id") == root_id and s.get("folder") == folder:
            return True
    return False


def _fresh(row: ObsPeaks | None, size: int, mtime_ns: int) -> bool:
    return (
        row is not None
        and row.src_size == size
        and row.src_mtime_ns == mtime_ns
        and (row.failed or (row.buckets is not None and len(row.buckets) == BUCKETS))
    )


def peaks_state(obs, main, root: int | None, path: str) -> PeaksState:
    """Blocking (call off the event loop). Raises the serving errors for an unknown, missing,
    vanished or non-audio file (404) or a malformed path (400). Closes `obs`."""
    try:
        served = files.resolve(obs, root, path)
    except files.NotMedia:
        raise files.NotServable("No waveform for this kind of file") from None
    if served.kind != "audio":
        raise files.NotServable("No waveform for this kind of file")
    row = obs.get(ObsPeaks, (served.root_id, served.rel))
    if _fresh(row, served.size, served.mtime_ns):
        failed = bool(row.failed)
        data = bytes(BUCKETS) if failed else bytes(row.buckets)
        obs.close()
        return PeaksState(data=data, failed=failed)
    obs.close()
    folder = served.rel.rpartition("/")[0]  # "" for a file at the root
    with _create_lock:
        if _active(main, served.root_id, folder):
            return PeaksState()
        job = Job(
            type=JobType.OBSERVATORY_PEAKS,
            status=JobStatus.PENDING,
            settings=json.dumps({"root_id": served.root_id, "folder": folder}),
        )
        main.add(job)
        main.commit()
        return PeaksState(queue=(job.id, served.root_id, folder))


async def queue_peaks(job_id: int, root_id: int, folder: str) -> None:
    from app.queue import enqueue

    await enqueue(job_id, run_peaks_job, job_id, root_id, folder)


def _stale_files(root_id: int, folder: str) -> list[tuple[str, str, int, int, float | None]]:
    """Every direct-child audio file in `folder` whose stored peaks are absent or stale, as
    `(rel_path, real_path, size, mtime_ns, duration)`. A missing or vanished file is skipped."""
    obs = ObsSession()
    try:
        entries = [
            (e.rel_path, e.duration)
            for e in obs.query(ObsEntry)
            .filter(
                ObsEntry.root_id == root_id,
                ObsEntry.folder == folder,
                ObsEntry.kind == "audio",
                ObsEntry.missing.is_(False),
            )
            .order_by(ObsEntry.rel_path)
            .all()
        ]
    finally:
        obs.close()

    stale: list[tuple[str, str, int, int, float | None]] = []
    for rel, duration in entries:
        obs = ObsSession()
        try:
            served = files.resolve(obs, root_id, rel)  # closes obs
            row = obs.get(ObsPeaks, (root_id, rel))
            if not _fresh(row, served.size, served.mtime_ns):
                stale.append((rel, served.real, served.size, served.mtime_ns, duration))
        except (files.CatalogueError, SandboxError, ValueError):
            pass  # vanished, refused or unknown: nothing to store, keep going
        finally:
            obs.close()
    return stale


def _store(
    root_id: int,
    rel: str,
    buckets: bytes | None,
    size: int,
    mtime_ns: int,
    duration: float | None,
) -> None:
    obs = ObsSession()
    try:
        if not is_live(obs, root_id):  # the library was removed while this decoded
            return
        entry = obs.get(ObsEntry, (root_id, rel))
        if entry is None:  # a rescan deleted the file meanwhile
            return
        if entry.duration != duration:  # its length was corrected meanwhile: draw it again
            return
        row = obs.get(ObsPeaks, (root_id, rel))
        if row is None:
            row = ObsPeaks(root_id=root_id, rel_path=rel)
            obs.add(row)
        row.buckets = buckets
        row.failed = buckets is None
        row.src_size = size
        row.src_mtime_ns = mtime_ns
        obs.commit()
    finally:
        obs.close()


def _purge_if_removed(root_id: int) -> None:
    """A library removed while this ran: delete anything the job wrote late (favorites and names
    are kept)."""
    from app.services.observatory_cache import remove_library_cache

    obs = ObsSession()
    try:
        if purge_if_removed(obs, root_id):
            remove_library_cache(root_id)
    except Exception:  # noqa: BLE001 - the start-up sweep still catches the cache files
        pass
    finally:
        obs.close()


def _update(job_id: int, **fields) -> None:
    """Commit a few Job fields on a short-lived session, so none is held across a decode."""
    db = SessionLocal()
    try:
        job = db.get(Job, job_id)
        if job is None:
            return
        for name, value in fields.items():
            setattr(job, name, value)
        db.commit()
    finally:
        db.close()


def _cancel(job_id: int) -> None:
    _update(job_id, status=JobStatus.CANCELLED, current_file=None, finished_at=now())
    db = SessionLocal()
    try:
        log(db, job_id, "Waveform batch cancelled")
    finally:
        db.close()


def run_peaks_job(job_id: int, root_id: int, folder: str) -> None:
    """Job body (a queue worker thread): find the folder's stale files, decode them one at a
    time, store each, and end its own Job row. No database session is held across a decode."""
    try:
        db = SessionLocal()
        try:
            job = db.get(Job, job_id)
            if job is None:
                return
            job.status = JobStatus.RUNNING
            job.started_at = now()
            db.commit()
            log(db, job_id, f"Drawing waveforms for {folder or 'the main folder'}")
        finally:
            db.close()
        arm_cancel(job_id)

        stale = _stale_files(root_id, folder)
        total = len(stale)
        _update(
            job_id,
            total_files=total,
            processed_files=0,
            progress=100.0 if total == 0 else 0.0,
            current_file=None,
        )

        done = 0
        for rel, real, size, mtime_ns, duration in stale:
            if should_cancel(job_id):
                _cancel(job_id)
                return
            if not os.path.exists(real):
                done += 1
                _update(job_id, processed_files=done, progress=done / total * 100, current_file=rel)
                continue
            buckets: bytes | None = None
            error: Exception | None = None
            try:
                with _DECODE_SLOTS:
                    buckets = compute_peaks(
                        real,
                        BUCKETS,
                        lambda: should_cancel(job_id),
                        decode_timeout(duration),
                        duration,
                    )
            except PeaksCancelled:
                _cancel(job_id)
                return
            except Exception as e:  # noqa: BLE001 - one bad file never sinks the batch
                if not os.path.exists(real):  # vanished mid-decode: store nothing
                    done += 1
                    _update(
                        job_id,
                        processed_files=done,
                        progress=done / total * 100,
                        current_file=rel,
                    )
                    continue
                error = e
            _store(root_id, rel, buckets, size, mtime_ns, duration)
            if error is not None:
                db = SessionLocal()
                try:
                    log(db, job_id, f"Could not draw a waveform for {rel}: {error}", "error")
                finally:
                    db.close()
            done += 1
            _update(job_id, processed_files=done, progress=done / total * 100, current_file=rel)

        _update(
            job_id,
            status=JobStatus.COMPLETED,
            processed_files=done,
            progress=100.0,
            current_file=None,
            finished_at=now(),
        )
        db = SessionLocal()
        try:
            log(db, job_id, f"Waveforms ready: {done} file(s)")
        finally:
            db.close()
    except Exception as e:  # noqa: BLE001 - the row must end FAILED, never stay RUNNING
        db = SessionLocal()
        try:
            fail_job(db, db.get(Job, job_id), e)
        finally:
            db.close()
    finally:
        clear_cancel(job_id)
        _purge_if_removed(root_id)
