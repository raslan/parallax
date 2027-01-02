"""A sync where something goes wrong: nothing finished is lost, and every failure says why."""

import asyncio
import json
import os

import pytest

from app.models.download import Download, DownloadStatus
from app.models.settings import set_setting
from app.models.show import Show, ShowSource, ShowVideo, ShowVideoState
from app.services import (
    artwork,
    show_files,
    show_health,
    show_listing,
    show_seasons,
    show_sync,
    show_sync_report,
)
from app.services.download_common import is_rate_limited
from app.services.show_listing import Entry

DATES = {"a": "2025-03-01", "b": "2025-02-01", "c": "2025-01-01", "d": "2024-12-01"}


@pytest.fixture(autouse=True)
def env(fs_db, monkeypatch):
    monkeypatch.setattr(show_sync, "SessionLocal", fs_db)
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])
    monkeypatch.setattr(
        show_sync.nfo,
        "probe_date_and_plot",
        lambda path: (DATES.get(os.path.basename(path)[6:7]), None),
    )
    show_sync._active.clear()
    show_sync._runs.clear()
    show_health._last_run.clear()
    return fs_db


@pytest.fixture
def listing(monkeypatch):
    """url -> entries, or an exception to raise."""
    state = {}

    def fake(url, *, shorts, live):
        found = state.get(url, [])
        if isinstance(found, Exception):
            raise found
        return list(found)

    monkeypatch.setattr(show_listing, "list_entries", fake)
    return state


@pytest.fixture
def downloads(monkeypatch):
    seen = []
    errors = {}
    hooks = {}

    async def fake(download_id, max_concurrent=2):
        with show_sync.SessionLocal() as db:
            d = db.get(Download, download_id)
            key = d.url.rsplit("/", 1)[-1]
            seen.append(key)
            if key in errors:
                d.status, d.error = DownloadStatus.FAILED, errors[key]
            else:
                path = os.path.join(d.output_dir, f"{d.title}.mp4")
                await asyncio.to_thread(_write, path)
                d.status, d.output_path = DownloadStatus.COMPLETED, path
            db.commit()
        if key in hooks:
            await hooks[key]()

    monkeypatch.setattr(show_sync, "run_download", fake)
    return type("D", (), {"seen": seen, "errors": errors, "hooks": hooks})


def _write(path, data=b"clip"):
    with open(path, "wb") as f:
        f.write(data)


def entry(vid):
    return Entry(vid, f"Title {vid}", f"https://x.example/{vid}", 1, 60.0, None, "Up", "videos")


LIST = "https://x.example/list"


@pytest.fixture
def show(env, tmp_path):
    folder = tmp_path / "Alpha"
    folder.mkdir()
    with env() as db:
        s = Show(name="Alpha", folder=str(folder))
        s.sources.append(ShowSource(url=LIST, kind="playlist", title="P", season_number=1))
        db.add(s)
        db.commit()
        return s.id


def rows(env, show_id):
    with env() as db:
        return {v.video_id: v for v in db.query(ShowVideo).filter_by(show_id=show_id)}


def sync(show_id):
    asyncio.run(show_sync.run_sync(show_id))


def names(tmp_path, season="Season 01"):
    folder = tmp_path / "Alpha" / season
    return sorted(p.name for p in folder.glob("*.mp4")) if folder.is_dir() else []


def interrupted(env, show_id, tmp_path, vid, *, state="downloading", **fields):
    """A video whose download finished before the app stopped, still in its staging folder."""
    staging = tmp_path / "Alpha" / ".pending" / "sync-old"
    staging.mkdir(parents=True, exist_ok=True)
    path = staging / f"Title {vid}.mp4"
    path.write_bytes(b"clip")
    with env() as db:
        d = Download(
            url=f"https://x.example/{vid}",
            title=f"Title {vid}",
            output_dir=str(staging),
            output_path=str(path),
            status=DownloadStatus.COMPLETED,
            show_id=show_id,
        )
        db.add(d)
        db.flush()
        source = db.query(ShowSource).filter_by(show_id=show_id).first()
        db.add(
            ShowVideo(
                show_id=show_id,
                source_id=source.id if source else None,
                video_id=vid,
                title=f"Title {vid}",
                state=state,
                download_id=d.id,
                **fields,
            )
        )
        db.commit()
    return path


@pytest.mark.parametrize("error", [OSError("disk full"), RuntimeError("odd")])
def test_one_video_that_cannot_be_filed_fails_alone(
    env, show, listing, downloads, monkeypatch, tmp_path, error
):
    real = show_files.file_video

    def flaky(db, s, v, path, *a, **k):
        if v.video_id == "b":
            raise error
        return real(db, s, v, path, *a, **k)

    monkeypatch.setattr(show_files, "file_video", flaky)
    listing[LIST] = [entry(x) for x in "abc"]
    sync(show)
    got = rows(env, show)
    assert {k: v.state for k, v in got.items()} == {"a": "filed", "b": "failed", "c": "filed"}
    assert got["b"].last_error

    monkeypatch.setattr(show_files, "file_video", real)
    sync(show)
    assert rows(env, show)["b"].state == "filed"
    assert sorted(downloads.seen) == ["a", "b", "c"]


def test_a_video_that_cannot_be_numbered_fails_alone(env, show, listing, downloads, monkeypatch):
    real = show_seasons.season_for

    def flaky(db, s, source, video, section):
        if video.video_id == "b":
            raise RuntimeError("odd")
        return real(db, s, source, video, section)

    monkeypatch.setattr(show_seasons, "season_for", flaky)
    listing[LIST] = [entry(x) for x in "abc"]
    sync(show)
    got = rows(env, show)
    assert {k: v.state for k, v in got.items()} == {"a": "filed", "b": "failed", "c": "filed"}
    assert (got["a"].episode, got["c"].episode) == (1, 2)


def test_a_download_finished_before_a_restart_is_filed_not_fetched_again(
    env, show, listing, downloads, tmp_path
):
    interrupted(env, show, tmp_path, "a")
    show_sync.reap_orphans()
    assert "restart" in rows(env, show)["a"].last_error
    listing[LIST] = [entry("a"), entry("b")]
    sync(show)
    assert downloads.seen == ["b"]
    got = rows(env, show)
    assert (got["a"].state, got["b"].state) == ("filed", "filed")
    assert (got["a"].episode, got["b"].episode) == (1, 2)
    assert got["a"].last_error is None


def test_a_recovered_video_is_numbered_with_the_batch_by_upload_date(
    env, show, listing, downloads, tmp_path
):
    with env() as db:
        db.get(Show, show).episode_order = "upload_date"
        db.commit()
    interrupted(env, show, tmp_path, "b")
    show_sync.reap_orphans()
    listing[LIST] = [entry(x) for x in "abc"]
    sync(show)
    got = rows(env, show)
    assert [got[x].episode for x in "cba"] == [1, 2, 3]
    assert sorted(downloads.seen) == ["a", "c"]


def test_a_recovered_channel_video_keeps_oldest_first(env, show, listing, downloads, tmp_path):
    with env() as db:
        db.query(ShowSource).update({"kind": "channel"})
        db.commit()
    interrupted(env, show, tmp_path, "b")
    interrupted(env, show, tmp_path, "d")
    show_sync.reap_orphans()
    # `d` has left the channel, so it is older than everything still listed.
    listing[LIST] = [entry(x) for x in "abc"]
    sync(show)
    got = rows(env, show)
    assert [got[x].episode for x in "dcba"] == [1, 2, 3, 4]


def test_a_finished_download_is_filed_when_its_source_cannot_be_listed(
    env, show, listing, downloads, tmp_path
):
    interrupted(env, show, tmp_path, "a")
    show_sync.reap_orphans()
    listing[LIST] = show_listing.ListingError("No answer.")
    sync(show)
    assert rows(env, show)["a"].state == "filed" and downloads.seen == []


def test_a_stop_between_the_move_and_the_record_keeps_the_file(
    env, show, listing, downloads, monkeypatch, tmp_path
):
    """The file is already in its season folder, but the app stopped before the record said so."""

    class Killed(BaseException):
        pass

    real = show_files.file_video

    def dies(db, s, v, path, *a, **k):
        real(db, s, v, path, *a, **k)
        raise Killed

    monkeypatch.setattr(show_files, "file_video", dies)
    listing[LIST] = [entry("a")]
    with pytest.raises(Killed):
        sync(show)
    monkeypatch.setattr(show_files, "file_video", real)
    show_sync.reap_orphans()
    sync(show)
    got = rows(env, show)["a"]
    assert got.state == "filed" and os.path.isfile(got.path)
    assert downloads.seen == ["a"] and names(tmp_path) == [os.path.basename(got.path)]


def test_a_failure_after_the_move_puts_the_file_back(
    env, show, listing, downloads, monkeypatch, tmp_path
):
    real = show_files._episode_nfo

    def broken(*a):
        raise OSError(28, "No space left on device")

    monkeypatch.setattr(show_files, "_episode_nfo", broken)
    listing[LIST] = [entry("a")]
    sync(show)
    got = rows(env, show)["a"]
    assert got.state == "failed" and "No space left on device" in got.last_error
    assert names(tmp_path) == []
    monkeypatch.setattr(show_files, "_episode_nfo", real)
    sync(show)
    assert rows(env, show)["a"].state == "filed"
    assert downloads.seen == ["a"]
    assert names(tmp_path) == ["Alpha - S01E01 - Title a.mp4"]


def test_an_unexpected_end_keeps_what_was_downloaded(env, show, listing, downloads, monkeypatch):
    real = show_sync._finish

    def broken(*a):
        raise RuntimeError("odd")

    monkeypatch.setattr(show_sync, "_finish", broken)
    listing[LIST] = [entry("a")]
    with pytest.raises(RuntimeError):
        sync(show)
    assert rows(env, show)["a"].state == "failed"
    monkeypatch.setattr(show_sync, "_finish", real)
    sync(show)
    assert rows(env, show)["a"].state == "filed" and downloads.seen == ["a"]


def test_a_cancel_files_what_finished(env, show, listing, downloads):
    async def stop():
        show_sync.cancel_sync(show)

    with env() as db:
        set_setting(db, "max_concurrent_downloads", "1")
    downloads.hooks["a"] = stop
    listing[LIST] = [entry(x) for x in "abc"]
    sync(show)
    got = rows(env, show)
    assert {k: v.state for k, v in got.items()} == {"a": "filed", "b": "failed", "c": "failed"}
    assert "stopped" in got["b"].last_error
    with env() as db:
        assert db.query(Download).filter_by(status=DownloadStatus.PENDING).count() == 0


def test_a_cancel_marks_only_the_running_download(env, show, listing, downloads, monkeypatch):
    """Download ids are reused once their rows are pruned, so a mark left on a download that
    never ran would stop a video of the next sync."""
    marked = []
    monkeypatch.setattr(show_sync, "cancel_download", marked.append)

    async def stop():
        show_sync.cancel_sync(show)

    downloads.hooks["a"] = stop
    with env() as db:
        set_setting(db, "max_concurrent_downloads", "1")
    listing[LIST] = [entry(x) for x in "abc"]
    sync(show)
    assert marked == [rows(env, show)["a"].download_id]


@pytest.mark.parametrize(
    ("raw", "shown"),
    [
        (
            "[yt-dlp 2025.1] exited with code 1\n\n[youtube] a: Downloading\n"
            "ERROR: [youtube] a: Sign in to confirm your age. See "
            "https://github.com/yt-dlp/yt-dlp/wiki/FAQ for more",
            "Sign in to confirm your age.",
        ),
        (
            "yt-dlp not found. Go to Settings → Downloads and click Install.",
            "The downloader was not found. Go to Settings → Downloads and click Install.",
        ),
        ("Interrupted by container restart", "Interrupted by container restart"),
        (
            "[yt-dlp 1] exited with code 1\n\nERROR: unable to download video data: HTTP Error 503",
            "unable to download video data: HTTP Error 503",
        ),
        (None, "The download did not finish."),
    ],
)
def test_a_failed_download_says_the_real_reason(env, show, listing, downloads, raw, shown):
    downloads.errors["a"] = raw
    listing[LIST] = [entry("a")]
    sync(show)
    reason = rows(env, show)["a"].last_error
    assert shown in reason
    assert "yt-dlp" not in reason.lower()


def test_a_failure_shows_while_the_others_still_download(env, show, listing, downloads):
    with env() as db:
        set_setting(db, "max_concurrent_downloads", "1")
    downloads.errors["a"] = "ERROR: HTTP Error 503"
    seen = {}

    async def look():
        seen["row"] = rows(env, show)["a"]
        seen["snap"] = show_sync.snapshot(show)

    downloads.hooks["b"] = look
    listing[LIST] = [entry(x) for x in "abc"]
    sync(show)
    assert seen["row"].state == "failed" and "503" in seen["row"].last_error
    queue = {q["title"]: q for q in seen["snap"]["queue"]}
    assert queue["Title a"]["state"] == "failed" and "503" in queue["Title a"]["reason"]
    assert queue["Title b"]["state"] == "downloaded"
    assert queue["Title c"]["state"] == "waiting"


def test_every_source_that_cannot_be_listed_is_shown_and_the_rest_sync(
    env, show, listing, downloads
):
    with env() as db:
        s = db.get(Show, show)
        for n, name in ((1, "Two"), (2, "Three")):
            s.sources.append(
                ShowSource(
                    url=f"https://x.example/{name}",
                    kind="playlist",
                    title=name,
                    season_number=n + 1,
                    position=n,
                )
            )
        db.commit()
    listing[LIST] = show_listing.ListingError("No answer.")
    listing["https://x.example/Two"] = RuntimeError("odd")
    listing["https://x.example/Three"] = [entry("a")]
    sync(show)
    snap = show_sync.snapshot(show)
    assert len(snap["errors"]) == 2
    assert snap["errors"][0] == "P: No answer." and snap["errors"][1].startswith("Two: ")
    assert "P: No answer." in snap["error"] and "Two: " in snap["error"]
    assert rows(env, show)["a"].state == "filed"


def test_the_summary_says_what_happened_and_outlives_a_restart(env, show, listing, downloads):
    downloads.errors["b"] = "ERROR: HTTP Error 503"
    downloads.errors["c"] = "ERROR: Private video"
    listing[LIST] = [entry(x) for x in "abc"]
    sync(show)
    show_sync._runs.clear()
    summary = show_sync.snapshot(show)["summary"]
    assert (summary["added"], summary["held"]) == (1, 0)
    assert [(f["title"], "503" in f["reason"]) for f in summary["failed"]] == [("Title b", True)]
    assert [f["title"] for f in summary["unavailable"]] == ["Title c"]
    assert summary["finished_at"]


def test_a_restart_during_a_sync_is_in_the_summary(env, show, tmp_path):
    interrupted(env, show, tmp_path, "a")
    with env() as db:
        show_sync_report.open_summary(db.get(Show, show), [db.query(ShowVideo).one().id])
        db.commit()
    show_sync.reap_orphans()
    summary = show_sync.snapshot(show)["summary"]
    assert "restarted" in summary["errors"][0]
    assert [f["title"] for f in summary["failed"]] == ["Title a"]


def test_the_sweep_leaves_a_finished_download_and_drops_the_rest(
    env, show, downloads, monkeypatch, tmp_path
):
    kept = interrupted(env, show, tmp_path, "a", state=ShowVideoState.FAILED)
    stale = tmp_path / "Alpha" / ".pending" / "sync-stale"
    stale.mkdir()
    (stale / "x.mp4.part").write_bytes(b"p")
    seen = {}

    def look(url, *, shorts, live):
        seen["kept"], seen["stale"] = kept.exists(), stale.exists()
        return []

    monkeypatch.setattr(show_listing, "list_entries", look)
    sync(show)
    assert seen == {"kept": True, "stale": False}
    assert rows(env, show)["a"].state == "filed"


def test_the_stream_sends_the_queue_only_when_it_changed(env, show, monkeypatch):
    from app.api import shows

    monkeypatch.setattr(shows, "SessionLocal", env)
    row = [{"id": 1, "title": "T", "state": "waiting", "reason": None}]
    snaps = [
        {"active": True, "done": 0, "queue": row},
        {"active": True, "done": 1, "queue": row},
        {"active": True, "done": 1, "queue": []},
    ]
    monkeypatch.setattr(show_sync, "snapshot", lambda _id: dict(snaps.pop(0)))

    async def read():
        stream = (await shows.sync_stream(show)).body_iterator
        return [json.loads((await anext(stream)).removeprefix("data: ")) for _ in range(3)]

    got = asyncio.run(read())
    assert [(g["done"], g["queue"]) for g in got] == [(0, row), (1, None), (1, [])]


def test_an_unexpected_end_leaves_no_download_waiting(env, show, tmp_path):
    interrupted(env, show, tmp_path, "a").unlink()
    with env() as db:
        db.query(Download).one().status = DownloadStatus.PENDING
        db.commit()
    show_sync._settle_unfinished("The sync stopped unexpectedly.", show)
    with env() as db:
        assert db.query(Download).one().status == DownloadStatus.CANCELLED


LIMIT = (
    "ERROR: [youtube] b: Video unavailable. This content isn't available, try again later. The "
    "current session has been rate-limited by YouTube for up to an hour."
)


def test_a_rate_limit_stops_the_sync_and_keeps_the_rest_waiting(env, show, listing, downloads):
    with env() as db:
        set_setting(db, "shows_concurrent_downloads", "1")
    downloads.errors["b"] = LIMIT
    listing[LIST] = [entry(x) for x in "abcd"]
    sync(show)
    assert downloads.seen == ["a", "b"]
    got = rows(env, show)
    assert {k: v.state for k, v in got.items()} == dict(
        a="filed", b="failed", c="failed", d="failed"
    )
    assert {got[k].last_error for k in "bcd"} == {show_sync_report.LIMITED}
    summary = show_sync.snapshot(show)["summary"]
    assert (summary["added"], summary["waiting"], summary["failed"]) == (1, 3, [])
    assert summary["limited_by"] == "x.example" and not summary["stopped"]

    downloads.errors.clear()
    sync(show)
    assert downloads.seen == ["a", "b", "b", "c", "d"]
    summary = show_sync.snapshot(show)["summary"]
    assert (summary["added"], summary["waiting"], summary["limited_by"]) == (3, 0, None)


def test_a_rate_limit_lets_a_running_download_finish(env, show, listing, downloads, monkeypatch):
    with env() as db:
        set_setting(db, "shows_concurrent_downloads", "2")
    downloads.errors["a"] = LIMIT
    limited = asyncio.Event()
    real = show_sync._pause

    def pause(run, site):
        real(run, site)
        limited.set()

    monkeypatch.setattr(show_sync, "_pause", pause)
    downloads.hooks["b"] = limited.wait
    listing[LIST] = [entry(x) for x in "abcd"]
    sync(show)
    assert limited.is_set() and sorted(downloads.seen) == ["a", "b"]
    assert rows(env, show)["b"].state == "filed"


@pytest.mark.parametrize(
    "error",
    [
        LIMIT,
        "ERROR: [youtube] b: Sign in to confirm you\u2019re not a bot. Use --cookies",
        "ERROR: Unable to download webpage: HTTP Error 429: Too Many Requests",
    ],
)
def test_a_rate_limit_is_never_taken_for_a_video_that_is_gone(error):
    assert is_rate_limited(error) and show_sync_report.permanent_reason(error) is None


def test_what_is_not_a_rate_limit():
    gone = "ERROR: [youtube] b: Video unavailable"
    assert not is_rate_limited(gone) and show_sync_report.permanent_reason(gone)
    assert not is_rate_limited("WARNING: HTTP Error 429\nERROR: HTTP Error 503")
    subs = "ERROR: Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests"
    assert not is_rate_limited(subs)


def test_a_summary_from_an_older_version_still_reads(env, show):
    with env() as db:
        db.get(Show, show).last_sync = json.dumps({"finished_at": "2026-01-01T00:00:00"})
        db.commit()
        assert show_sync_report.summary(db, show)["limited_by"] is None


@pytest.mark.parametrize(
    ("url", "name"),
    [
        ("https://www.youtube.com/watch?v=1", "YouTube"),
        ("https://youtu.be/1", "YouTube"),
        ("https://www.x.example/1", "x.example"),
    ],
)
def test_the_site_is_named(url, name):
    assert show_sync_report.site_name(url) == name
