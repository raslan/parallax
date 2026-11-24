import asyncio
import threading
import time

from app import queue


def _reset(n: int) -> None:
    queue._queue = None
    queue._pending.clear()
    queue._loop = None
    queue.init_queue(n)


def test_raising_limit_lets_more_jobs_run_at_once(monkeypatch):
    monkeypatch.setattr("app.services.stats.record_finished_job", lambda job_id: None)

    async def scenario() -> int:
        _reset(1)
        await queue.start_worker()
        lock = threading.Lock()
        state = {"running": 0, "peak": 0}
        release = threading.Event()

        def job() -> None:
            with lock:
                state["running"] += 1
                state["peak"] = max(state["peak"], state["running"])
            release.wait(5)
            with lock:
                state["running"] -= 1

        for i in range(1, 4):
            await queue.enqueue(i, job)
        await asyncio.sleep(0.2)
        assert state["running"] == 1
        # Change the setting from another thread, like the settings route does.
        await asyncio.to_thread(queue.update_max_concurrent, 3)
        await asyncio.sleep(0.3)
        peak_while_held = state["running"]
        release.set()
        await asyncio.sleep(0.2)
        return peak_while_held

    assert asyncio.run(scenario()) == 3


def test_lowering_limit_caps_new_starts(monkeypatch):
    monkeypatch.setattr("app.services.stats.record_finished_job", lambda job_id: None)

    async def scenario() -> int:
        _reset(3)
        await queue.start_worker()
        lock = threading.Lock()
        state = {"running": 0, "late_peak": 0}
        late = threading.Event()
        gates = [threading.Event() for _ in range(5)]

        def job(i: int) -> None:
            with lock:
                state["running"] += 1
                if late.is_set():
                    state["late_peak"] = max(state["late_peak"], state["running"])
            gates[i].wait(5)
            with lock:
                state["running"] -= 1

        for i in range(5):
            await queue.enqueue(i + 1, job, i)
        await asyncio.sleep(0.2)
        assert state["running"] == 3
        await asyncio.to_thread(queue.update_max_concurrent, 1)
        await asyncio.sleep(0.1)
        late.set()
        # Finish the three running jobs; only one of the waiting two may start.
        for i in range(3):
            gates[i].set()
            time.sleep(0.1)
        await asyncio.sleep(0.3)
        peak = state["late_peak"]
        for g in gates:
            g.set()
        await asyncio.sleep(0.2)
        return peak

    assert asyncio.run(scenario()) == 1
