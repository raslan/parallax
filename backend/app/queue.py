"""
Asyncio job queue with configurable concurrency.

Jobs are tracked by job_id so pending ones can be cancelled before they start.
A semaphore gates how many run concurrently; a single dispatcher pulls from the
queue and spawns tasks, each of which acquires the semaphore before running.
"""

import asyncio
import logging
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from app.services import job_files
from app.services.common import spawn
from app.services.download_common import ResizableSemaphore

_queue: asyncio.Queue | None = None
_pending: set[int] = set()
_semaphore: ResizableSemaphore | None = None
_executor: ThreadPoolExecutor | None = None
# The semaphore is the only concurrency limit. The pool is sized for the highest
# value the setting allows (le=32 in api/settings.py) and never replaced, so a
# resize can't strand running jobs on an old pool or starve new ones.
_EXECUTOR_THREADS = 32
_max_concurrent: int = 1
_loop: asyncio.AbstractEventLoop | None = None
logger = logging.getLogger(__name__)


def _get_queue() -> asyncio.Queue:
    global _queue
    if _queue is None:
        _queue = asyncio.Queue()
    return _queue


def init_queue(max_concurrent: int = 1) -> None:
    """Call once at startup (before start_worker) with the saved setting."""
    global _max_concurrent, _semaphore, _executor
    _max_concurrent = max_concurrent
    _semaphore = ResizableSemaphore(max_concurrent)
    _executor = ThreadPoolExecutor(max_workers=_EXECUTOR_THREADS, thread_name_prefix="job-worker")


def update_max_concurrent(n: int) -> None:
    """Apply a new concurrency limit at runtime.

    Growing lets queued jobs start at once; shrinking never interrupts a running
    job, the extra slots just aren't reused as they finish. Safe to call from any
    thread (the settings route runs in the threadpool)."""
    global _max_concurrent
    _max_concurrent = n
    sem = _semaphore
    if sem is None:
        return  # init_queue will pick up _max_concurrent
    if _loop is not None and _loop.is_running():
        _loop.call_soon_threadsafe(sem.resize, n)
    else:
        sem.resize(n)


async def enqueue(job_id: int | None, fn: Callable, *args: Any) -> None:
    """Enqueue a job. Pass job_id for cancellable jobs, None for fire-and-forget."""
    if job_id is not None:
        _pending.add(job_id)
    await _get_queue().put((job_id, fn, args))


def enqueue_threadsafe(job_id: int | None, fn: Callable, *args: Any) -> None:
    """Enqueue from a non-event-loop thread (e.g. a job running inside the
    queue's own ThreadPoolExecutor that wants to chain another job). Same
    semaphore/executor as enqueue() — just scheduled onto the running loop
    from outside it instead of awaited directly."""
    if _loop is None:
        raise RuntimeError("queue worker not started")
    asyncio.run_coroutine_threadsafe(enqueue(job_id, fn, *args), _loop)


def _mark_job_crashed(job_id: int | None, exc: BaseException) -> None:
    """Safety net for a job function that raised out of its own error handling.

    Every job body is supposed to end its Job row itself, but a failure inside
    the handler (or a bug before one exists) used to vanish here, leaving the row
    RUNNING forever — which also blocks any rescan of that library. Only rows
    still PENDING/RUNNING are touched, so a job that already ended keeps its state.
    """
    if job_id is None:
        return
    from app.database import SessionLocal
    from app.models.job import Job, JobStatus
    from app.services.common import clear_cancel, now

    db = SessionLocal()
    try:
        job = db.get(Job, job_id)
        if job is not None and job.status in (JobStatus.PENDING, JobStatus.RUNNING):
            job.status = JobStatus.FAILED
            job.error = f"{type(exc).__name__}: {exc}"
            job.finished_at = now()
            db.commit()
        clear_cancel(job_id)
    except Exception:
        logger.exception("could not mark crashed job %s failed", job_id)
    finally:
        db.close()


def cancel_pending(job_id: int) -> bool:
    if job_id in _pending:
        _pending.discard(job_id)
        job_files.release(job_id)
        return True
    return False


async def start_worker() -> None:
    global _loop
    if _semaphore is None:
        init_queue(_max_concurrent)

    loop = asyncio.get_event_loop()
    _loop = loop
    q = _get_queue()

    async def _run(job_id: int | None, fn: Callable, args: tuple) -> None:
        async with _semaphore:
            if job_id is not None:
                if job_id not in _pending:
                    return  # cancelled while waiting for its turn
                _pending.discard(job_id)
            try:
                await loop.run_in_executor(_executor, fn, *args)
            except Exception as exc:
                logger.exception("job %s (%s) crashed", job_id, getattr(fn, "__name__", fn))
                await loop.run_in_executor(None, _mark_job_crashed, job_id, exc)
            finally:
                if job_id is not None:
                    job_files.release(job_id)
            # One durable, file-agnostic stat event per finished job (never raises).
            from app.services.stats import record_finished_job

            await loop.run_in_executor(None, record_finished_job, job_id)

    async def _dispatcher() -> None:
        while True:
            job_id, fn, args = await q.get()
            try:
                spawn(_run(job_id, fn, args))
            finally:
                q.task_done()

    spawn(_dispatcher())
