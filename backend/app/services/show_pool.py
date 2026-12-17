"""One pool for the downloads of every show sync, with a wait between videos.

A slot stays taken while it waits, so the spacing holds across shows that sync at once.
"""

import asyncio
import secrets
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.models.settings import get_setting

CONCURRENT_KEY = "shows_concurrent_downloads"
DELAY_KEY = "shows_delay_seconds"
JITTER_KEY = "shows_delay_jitter_seconds"

sleep = asyncio.sleep


class Pool:
    def __init__(self) -> None:
        self.limit = 1
        self.busy = 0
        self.queue: deque[asyncio.Future[None]] = deque()

    def _grant(self) -> None:
        while self.queue and self.busy < self.limit:
            fut = self.queue.popleft()
            if not fut.done():
                self.busy += 1
                fut.set_result(None)

    def set_limit(self, limit: int) -> None:
        self.limit = limit
        self._grant()

    async def acquire(self) -> None:
        fut: asyncio.Future[None] = asyncio.get_running_loop().create_future()
        self.queue.append(fut)
        self._grant()
        try:
            await fut
        except asyncio.CancelledError:
            if fut.done() and not fut.cancelled():
                self.release()
            raise

    def release(self) -> None:
        self.busy -= 1
        self._grant()

    def has_waiting(self) -> bool:
        return any(not f.done() for f in self.queue)


pool = Pool()


@dataclass
class Pacing:
    slots: int
    delay: int
    jitter: int


def read_pacing(db: Session) -> Pacing:
    """The pool size (never above the Downloads limit) and the wait between videos."""
    ceiling = int(get_setting(db, "max_concurrent_downloads", "2"))
    chosen = int(get_setting(db, CONCURRENT_KEY, "0"))
    return Pacing(
        slots=min(chosen, ceiling) if chosen > 0 else ceiling,
        delay=int(get_setting(db, DELAY_KEY, "0")),
        jitter=int(get_setting(db, JITTER_KEY, "0")),
    )


async def run_paced(
    pacing: Pacing,
    download: Callable[[], Awaitable[None]],
    *,
    cancelled: Callable[[], bool],
    waiting: Callable[[int], None],
    started: Callable[[], None],
    finished: Callable[[], None],
) -> None:
    """Takes a slot, downloads one video, then keeps the slot through the wait when more
    videos are queued. Cancelling the task ends the wait."""
    await pool.acquire()
    try:
        if cancelled():
            return
        started()
        try:
            await download()
        finally:
            finished()
        if (pacing.delay or pacing.jitter) and pool.has_waiting():
            wait = pacing.delay + secrets.randbelow(pacing.jitter + 1)
            waiting(1)
            try:
                await sleep(wait)
            finally:
                waiting(-1)
    finally:
        pool.release()
