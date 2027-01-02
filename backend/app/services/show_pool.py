"""One pool for the downloads of every show sync, with a wait between videos.

Each slot remembers how long it has to rest, so the spacing holds across shows, and a sync can end
without sitting through a wait nobody needs.
"""

import asyncio
import secrets
import time
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.models.settings import get_setting

CONCURRENT_KEY = "shows_concurrent_downloads"
DELAY_KEY = "shows_delay_seconds"
JITTER_KEY = "shows_delay_jitter_seconds"

sleep = asyncio.sleep
clock = time.monotonic


class Pool:
    def __init__(self) -> None:
        self.limit = 1
        self.busy = 0
        self.queue: deque[asyncio.Future[float]] = deque()
        # When each free slot that is still resting may start its next video.
        self.resting: list[float] = []

    def _take_slot(self) -> float:
        """The time a free slot is ready at: one that has rested, else the first to be ready."""
        free = self.limit - self.busy
        # With fewer slots than before, the ones that rest longest are the ones that stay.
        self.resting = sorted(t for t in self.resting if t > clock())[-free:]
        return self.resting.pop(0) if len(self.resting) == free else clock()

    def _grant(self) -> None:
        while self.queue and self.busy < self.limit:
            fut = self.queue.popleft()
            if not fut.done():
                ready_at = self._take_slot()
                self.busy += 1
                fut.set_result(ready_at)

    def set_limit(self, limit: int) -> None:
        self.limit = limit
        self._grant()

    async def acquire(self) -> float:
        """Takes a slot and returns when it may start, which can be later than now."""
        fut: asyncio.Future[float] = asyncio.get_running_loop().create_future()
        self.queue.append(fut)
        self._grant()
        try:
            return await fut
        except asyncio.CancelledError:
            if fut.done() and not fut.cancelled():
                self.release(fut.result())
            raise

    def release(self, ready_at: float) -> None:
        self.busy -= 1
        self.resting.append(ready_at)
        self._grant()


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
    """Takes a slot, waits until it is ready, then downloads one video. The slot then rests for
    the wait chosen now, which only the next video sits through, whichever show it is from."""
    ready_at = await pool.acquire()
    try:
        # Never longer than the settings ask for now, so lowering the wait works at once.
        left = min(ready_at - clock(), pacing.delay + pacing.jitter)
        if left > 0:
            waiting(1)
            try:
                await sleep(left)
            finally:
                waiting(-1)
        if cancelled():
            return
        started()
        try:
            await download()
        finally:
            finished()
            rest = pacing.delay + (secrets.randbelow(pacing.jitter + 1) if pacing.jitter else 0)
            ready_at = clock() + rest
    finally:
        pool.release(ready_at)
