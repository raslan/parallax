import asyncio
import os
from pathlib import Path

import pytest

from app.models.download import Download, DownloadStatus
from app.models.settings import set_setting
from app.models.show import Show, ShowSource, ShowVideo
from app.services import artwork, show_listing, show_pool, show_sync
from app.services.show_listing import Entry


@pytest.fixture(autouse=True)
def env(fs_db, monkeypatch):
    monkeypatch.setattr(show_sync, "SessionLocal", fs_db)
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])
    show_sync._active.clear()
    show_sync._runs.clear()
    monkeypatch.setattr(show_pool, "pool", show_pool.Pool())
    return fs_db


@pytest.fixture
def listing(monkeypatch):
    state = {}
    monkeypatch.setattr(
        show_listing, "list_entries", lambda url, *, shorts, live: list(state.get(url, []))
    )
    return state


@pytest.fixture
def downloads(monkeypatch):
    stats = {"active": 0, "peak": 0, "ceiling": [], "queued_first": 0}

    async def fake(download_id, max_concurrent=2):
        stats["ceiling"].append(max_concurrent)
        stats["active"] += 1
        stats["peak"] = max(stats["peak"], stats["active"])
        for _ in range(5):
            await asyncio.sleep(0)
        for _ in range(5000 if len(stats["ceiling"]) == 1 else 0):
            if len(show_pool.pool.queue) >= stats["queued_first"]:
                break
            await asyncio.sleep(0.001)
        with show_sync.SessionLocal() as db:
            d = db.get(Download, download_id)
            path = os.path.join(d.output_dir, f"{d.title}.mp4")
            await asyncio.to_thread(Path(path).write_bytes, b"clip")
            d.status, d.output_path = DownloadStatus.COMPLETED, path
            db.commit()
        stats["active"] -= 1

    monkeypatch.setattr(show_sync, "run_download", fake)
    return stats


@pytest.fixture
def clock(monkeypatch):
    """A clock that moves only when something sleeps, or when a test moves it."""
    time = {"now": 1000.0}
    monkeypatch.setattr(show_pool, "clock", lambda: time["now"])
    return time


@pytest.fixture
def waits(monkeypatch, clock):
    seen = []

    async def fake_sleep(seconds):
        seen.append((seconds, show_pool.pool.busy))
        clock["now"] += seconds

    monkeypatch.setattr(show_pool, "sleep", fake_sleep)
    return seen


def entries(prefix, n):
    return [
        Entry(
            f"{prefix}{i}",
            f"T {prefix}{i}",
            f"https://x.example/{prefix}{i}",
            i,
            60.0,
            None,
            "U",
            "videos",
        )
        for i in range(n)
    ]


def make_show(env, tmp_path, name):
    folder = tmp_path / name
    folder.mkdir()
    with env() as db:
        s = Show(name=name, folder=str(folder))
        s.sources.append(
            ShowSource(url=f"https://x.example/{name}", kind="playlist", title="P", season_number=1)
        )
        db.add(s)
        db.commit()
        return s.id


def put(env, **settings):
    with env() as db:
        for k, v in settings.items():
            set_setting(db, k, str(v))


def run_all(*ids):
    async def go():
        await asyncio.gather(*(show_sync.run_sync(i) for i in ids))

    asyncio.run(go())


@pytest.mark.media
def test_unset_concurrency_follows_the_downloads_setting(env, tmp_path, listing, downloads):
    put(env, max_concurrent_downloads=2)
    sid = make_show(env, tmp_path, "Alpha")
    listing["https://x.example/Alpha"] = entries("a", 5)
    run_all(sid)
    assert downloads["peak"] == 2
    assert set(downloads["ceiling"]) == {2}


@pytest.mark.media
def test_shows_value_lowers_the_pool(env, tmp_path, listing, downloads):
    put(env, max_concurrent_downloads=3, shows_concurrent_downloads=1)
    sid = make_show(env, tmp_path, "Alpha")
    listing["https://x.example/Alpha"] = entries("a", 4)
    run_all(sid)
    assert downloads["peak"] == 1


@pytest.mark.media
def test_shows_value_never_passes_the_downloads_limit(env, tmp_path, listing, downloads):
    put(env, max_concurrent_downloads=2, shows_concurrent_downloads=5)
    sid = make_show(env, tmp_path, "Alpha")
    listing["https://x.example/Alpha"] = entries("a", 6)
    run_all(sid)
    assert downloads["peak"] == 2


@pytest.mark.media
def test_zero_means_same_as_downloads(env, tmp_path, listing, downloads):
    put(env, max_concurrent_downloads=3, shows_concurrent_downloads=0)
    sid = make_show(env, tmp_path, "Alpha")
    listing["https://x.example/Alpha"] = entries("a", 6)
    run_all(sid)
    assert downloads["peak"] == 3


@pytest.mark.media
def test_two_shows_at_once_share_one_pool(env, tmp_path, listing, downloads):
    put(env, max_concurrent_downloads=3, shows_concurrent_downloads=2)
    a = make_show(env, tmp_path, "Alpha")
    b = make_show(env, tmp_path, "Beta")
    listing["https://x.example/Alpha"] = entries("a", 4)
    listing["https://x.example/Beta"] = entries("b", 4)
    run_all(a, b)
    assert downloads["peak"] == 2
    with env() as db:
        assert db.query(ShowVideo).count() == 8


@pytest.mark.media
def test_delay_separates_videos_but_not_the_first_or_the_last(
    env, tmp_path, listing, downloads, waits
):
    put(env, max_concurrent_downloads=1, shows_delay_seconds=30)
    sid = make_show(env, tmp_path, "Alpha")
    listing["https://x.example/Alpha"] = entries("a", 3)
    run_all(sid)
    assert [w for w, _ in waits] == [30, 30]


@pytest.mark.media
def test_a_single_video_never_waits(env, tmp_path, listing, downloads, waits):
    put(env, shows_delay_seconds=30)
    sid = make_show(env, tmp_path, "Alpha")
    listing["https://x.example/Alpha"] = entries("a", 1)
    run_all(sid)
    assert waits == []


@pytest.mark.media
def test_no_delay_by_default(env, tmp_path, listing, downloads, waits):
    put(env, max_concurrent_downloads=1)
    sid = make_show(env, tmp_path, "Alpha")
    listing["https://x.example/Alpha"] = entries("a", 3)
    run_all(sid)
    assert waits == []


@pytest.mark.media
def test_a_waiting_slot_still_counts_against_the_pool(env, tmp_path, listing, downloads, waits):
    put(env, max_concurrent_downloads=1, shows_delay_seconds=5)
    a = make_show(env, tmp_path, "Alpha")
    b = make_show(env, tmp_path, "Beta")
    listing["https://x.example/Alpha"] = entries("a", 1)
    listing["https://x.example/Beta"] = entries("b", 1)
    downloads["queued_first"] = 1
    run_all(a, b)
    assert waits == [(5, 1)]
    assert downloads["peak"] == 1


@pytest.mark.media
def test_delay_applies_across_shows(env, tmp_path, listing, downloads, waits):
    put(env, max_concurrent_downloads=2, shows_concurrent_downloads=1, shows_delay_seconds=10)
    a = make_show(env, tmp_path, "Alpha")
    b = make_show(env, tmp_path, "Beta")
    listing["https://x.example/Alpha"] = entries("a", 2)
    listing["https://x.example/Beta"] = entries("b", 2)
    downloads["queued_first"] = 3
    run_all(a, b)
    assert [w for w, _ in waits] == [10, 10, 10]


@pytest.mark.media
def test_jitter_adds_a_random_part(env, tmp_path, listing, downloads, waits, monkeypatch):
    asked = []
    monkeypatch.setattr(show_pool.secrets, "randbelow", lambda n: asked.append(n) or n - 1)
    put(env, max_concurrent_downloads=1, shows_delay_seconds=10, shows_delay_jitter_seconds=4)
    sid = make_show(env, tmp_path, "Alpha")
    listing["https://x.example/Alpha"] = entries("a", 2)
    run_all(sid)
    assert set(asked) == {5}
    assert [w for w, _ in waits] == [14]


@pytest.mark.media
def test_a_video_queued_soon_after_waits_out_the_rest(
    env, tmp_path, listing, downloads, waits, clock
):
    put(env, max_concurrent_downloads=1, shows_delay_seconds=30)
    a = make_show(env, tmp_path, "Alpha")
    b = make_show(env, tmp_path, "Beta")
    listing["https://x.example/Alpha"] = entries("a", 1)
    listing["https://x.example/Beta"] = entries("b", 1)
    run_all(a)
    assert waits == []
    clock["now"] += 12
    run_all(b)
    assert waits == [(18, 1)]
    clock["now"] += 31
    listing["https://x.example/Beta"] = entries("b", 2)
    run_all(b)
    assert len(waits) == 1


def _paced(seconds=30):
    """Runs one do-nothing download through the pool."""

    async def download():
        pass

    return show_pool.run_paced(
        show_pool.Pacing(slots=1, delay=seconds, jitter=0),
        download,
        cancelled=lambda: False,
        waiting=lambda n: None,
        started=lambda: None,
        finished=lambda: None,
    )


def test_an_unused_slot_is_taken_before_one_that_is_resting(waits, clock):
    async def go():
        show_pool.pool.set_limit(2)
        await _paced()
        await _paced()
        assert waits == []
        await _paced()
        assert [w for w, _ in waits] == [30]

    asyncio.run(go())


def test_a_wait_lowered_in_the_settings_counts_at_once(waits, clock):
    async def go():
        show_pool.pool.set_limit(1)
        await _paced(3600)
        await _paced(5)
        assert [w for w, _ in waits] == [5]
        await _paced(0)
        assert len(waits) == 1

    asyncio.run(go())


def test_fewer_slots_keep_the_longest_rest(waits, clock):
    async def go():
        show_pool.pool.set_limit(2)
        await _paced(30)
        clock["now"] += 10
        await _paced(30)
        show_pool.pool.set_limit(1)
        await _paced()
        assert [w for w, _ in waits] == [30]

    asyncio.run(go())


def test_a_wait_that_is_cancelled_leaves_the_rest_of_it(monkeypatch, clock):
    async def never(_seconds):
        await asyncio.Event().wait()

    waited = []

    async def noted(seconds):
        waited.append(seconds)

    async def go():
        show_pool.pool.set_limit(1)
        await _paced()
        monkeypatch.setattr(show_pool, "sleep", never)
        task = asyncio.create_task(_paced())
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        clock["now"] += 20
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        monkeypatch.setattr(show_pool, "sleep", noted)
        await _paced()
        assert waited == [10]
        assert show_pool.pool.busy == 0

    asyncio.run(go())


@pytest.mark.media
def test_cancel_ends_a_wait_and_the_sync(env, tmp_path, listing, downloads):
    put(env, max_concurrent_downloads=1, shows_delay_seconds=3600)
    sid = make_show(env, tmp_path, "Alpha")
    listing["https://x.example/Alpha"] = entries("a", 3)

    async def go():
        task = asyncio.create_task(show_sync.run_sync(sid))
        for _ in range(2000):
            if show_sync.snapshot(sid)["waiting"]:
                break
            await asyncio.sleep(0.01)
        assert show_sync.snapshot(sid)["waiting"] == 1
        show_sync.cancel_sync(sid)
        await asyncio.wait_for(task, 5)

    asyncio.run(go())
    assert not show_sync.sync_active(sid)
    assert show_pool.pool.busy == 0
    with env() as db:
        states = sorted(v.state for v in db.query(ShowVideo))
    assert states == ["failed", "failed", "filed"]


def test_settings_round_trip_and_validation(client):
    got = client.get("/api/settings").json()
    assert got["shows_concurrent_downloads"] == 0
    assert got["shows_delay_seconds"] == 0
    assert got["shows_delay_jitter_seconds"] == 0
    r = client.patch(
        "/api/settings",
        json={
            "shows_concurrent_downloads": 3,
            "shows_delay_seconds": 20,
            "shows_delay_jitter_seconds": 5,
        },
    )
    assert r.status_code == 200
    got = client.get("/api/settings").json()
    assert (got["shows_concurrent_downloads"], got["shows_delay_seconds"]) == (3, 20)
    assert got["shows_delay_jitter_seconds"] == 5
    for bad in (
        {"shows_concurrent_downloads": 6},
        {"shows_concurrent_downloads": -1},
        {"shows_delay_seconds": 3601},
        {"shows_delay_seconds": -1},
        {"shows_delay_jitter_seconds": 3601},
    ):
        assert client.patch("/api/settings", json=bad).status_code == 422
    client.patch(
        "/api/settings",
        json={
            "shows_concurrent_downloads": 0,
            "shows_delay_seconds": 0,
            "shows_delay_jitter_seconds": 0,
        },
    )
