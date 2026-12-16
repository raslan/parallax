"""The Observatory peaks job: one small batch per (library, folder), queued lazily by the first
request for any waveform in that folder. `Job.settings` is `{"library_id": N, "folder": "..."}`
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
from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibPeaks
from app.observatory_db import ObsSession
from app.services import observatory_data
from app.services import observatory_files as files
from app.services.common import arm_cancel, clear_cancel, fail_job, log, now, should_cancel
from app.services.observatory_library import audio_duration, audio_in_folder
from app.services.observatory_peaks import (
    PeaksCancelled,
    compute_peaks,
    decode_timeout,
)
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
    queue: tuple[int, int, str] | None = None


def _active(db, library_id: int, folder: str) -> bool:
    for (settings,) in db.query(Job.settings).filter(
        Job.type == JobType.OBSERVATORY_PEAKS,
        Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING]),
    ):
        try:
            s = json.loads(settings or "{}")
        except ValueError:
            continue
        if s.get("library_id") == library_id and s.get("folder") == folder:
            return True
    return False


def _fresh(row: ObsLibPeaks | None, size: int, mtime_ns: int) -> bool:
    return (
        row is not None
        and row.src_size == size
        and row.src_mtime_ns == mtime_ns
        and (row.failed or (row.buckets is not None and len(row.buckets) == BUCKETS))
    )


def peaks_state(obs, main, library: int | None, path: str) -> PeaksState:
    """Blocking (call off the event loop). Raises the serving errors for an unknown, vanished or
    non-audio file (404) or a malformed path (400). Closes `main` (and `obs`)."""
    try:
        served = files.resolve(main, library, path)
    except files.NotMedia:
        obs.close()
        raise files.NotServable("No waveform for this kind of file") from None
    except Exception:
        obs.close()
        raise
    if served.kind != "audio":
        obs.close()
        raise files.NotServable("No waveform for this kind of file")
    row = obs.get(ObsLibPeaks, (served.library_id, served.rel))
    if _fresh(row, served.size, served.mtime_ns):
        failed = bool(row.failed)
        data = bytes(BUCKETS) if failed else bytes(row.buckets)
        obs.close()
        return PeaksState(data=data, failed=failed)
    obs.close()
    folder = served.rel.rpartition("/")[0]  # "" for a file at the root
    with SessionLocal() as jobs, _create_lock:
        if _active(jobs, served.library_id, folder):
            return PeaksState()
        job = Job(
            type=JobType.OBSERVATORY_PEAKS,
            status=JobStatus.PENDING,
            settings=json.dumps({"library_id": served.library_id, "folder": folder}),
        )
        jobs.add(job)
        jobs.commit()
        return PeaksState(queue=(job.id, served.library_id, folder))


async def queue_peaks(job_id: int, library_id: int, folder: str) -> None:
    from app.queue import enqueue

    await enqueue(job_id, run_peaks_job, job_id, library_id, folder)


def _stale_files(library_id: int, folder: str) -> list[tuple[str, str, int, int, float | None]]:
    """Every direct-child audio file in `folder` whose stored peaks are absent or stale, as
    `(rel_path, real_path, size, mtime_ns, duration)`. A vanished file is skipped."""
    with SessionLocal() as main:
        library = main.get(LibraryFolder, library_id)
        entries = audio_in_folder(main, library.path, folder) if library else []

    stale: list[tuple[str, str, int, int, float | None]] = []
    for rel, duration in entries:
        main = SessionLocal()
        obs = ObsSession()
        try:
            served = files.resolve(main, library_id, rel)  # closes main
            row = obs.get(ObsLibPeaks, (library_id, rel))
            if not _fresh(row, served.size, served.mtime_ns):
                stale.append((rel, served.real, served.size, served.mtime_ns, duration))
        except (files.CatalogueError, SandboxError, ValueError):
            pass  # vanished, refused or unknown: nothing to store, keep going
        finally:
            obs.close()
            main.close()
    return stale


def _store(
    library_id: int,
    rel: str,
    buckets: bytes | None,
    size: int,
    mtime_ns: int,
    duration: float | None,
) -> None:
    with SessionLocal() as main:
        library = main.get(LibraryFolder, library_id)
        if library is None or library.removed_at is not None:
            return  # the library was removed while this decoded
        if audio_duration(main, library.path, rel) != duration:
            return  # the file went away or its length was corrected: draw it again
    with ObsSession() as obs:
        row = obs.get(ObsLibPeaks, (library_id, rel))
        if row is None:
            row = ObsLibPeaks(folder_id=library_id, rel_path=rel)
            obs.add(row)
        row.buckets = buckets
        row.failed = buckets is None
        row.src_size = size
        row.src_mtime_ns = mtime_ns
        obs.commit()


def _purge_if_removed(library_id: int) -> None:
    """A library removed while this ran: delete anything the job wrote late."""
    with SessionLocal() as main:
        library = main.get(LibraryFolder, library_id)
        live = library is not None and library.removed_at is None
    if not live:
        observatory_data.drop_derived(library_id)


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


def run_peaks_job(job_id: int, library_id: int, folder: str) -> None:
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

        stale = _stale_files(library_id, folder)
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
            _store(library_id, rel, buckets, size, mtime_ns, duration)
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
        _purge_if_removed(library_id)
