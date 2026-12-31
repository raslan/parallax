import asyncio
import json
import os

import pytest

from app.models.download import Download, DownloadStatus
from app.models.show import Show, ShowSource, ShowVideo, ShowVideoState
from app.services import artwork, show_listing, show_sync
from app.services.show_listing import Entry


@pytest.fixture(autouse=True)
def env(fs_db, monkeypatch):
    monkeypatch.setattr(show_sync, "SessionLocal", fs_db)
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])
    show_sync._active.clear()
    show_sync._runs.clear()
    return fs_db


@pytest.fixture
def listing(monkeypatch):
    state = {"entries": []}

    def fake(url, *, shorts, live):
        return list(state["entries"])

    monkeypatch.setattr(show_listing, "list_entries", fake)
    return state


def _write_clip(path):
    with open(path, "wb") as f:
        f.write(b"clip")


@pytest.fixture
def downloads(monkeypatch):
    seen = []
    fail = set()
    errors = {}

    async def fake(download_id, max_concurrent=2):
        from app.services.show_sync import SessionLocal

        with SessionLocal() as db:
            d = db.get(Download, download_id)
            seen.append(d.url)
            if d.url.rsplit("/", 1)[-1] in fail:
                d.status = DownloadStatus.FAILED
                d.error = errors.get(d.url.rsplit("/", 1)[-1])
            else:
                path = os.path.join(d.output_dir, f"{d.title}.mp4")
                _write_clip(path)
                d.status = DownloadStatus.COMPLETED
                d.output_path = path
            db.commit()

    monkeypatch.setattr(show_sync, "run_download", fake)
    return type("D", (), {"seen": seen, "fail": fail, "errors": errors})


def entry(vid, uploader="Up"):
    return Entry(vid, f"Title {vid}", f"https://x.example/{vid}", 1, 60.0, None, uploader, "videos")


@pytest.fixture
def show(env, tmp_path):
    folder = tmp_path / "Alpha"
    folder.mkdir()
    with env() as db:
        s = Show(name="Alpha", folder=str(folder))
        s.sources.append(
            ShowSource(url="https://x.example/list", kind="playlist", title="P", season_number=1)
        )
        db.add(s)
        db.commit()
        return s.id


def rows(env, show_id):
    with env() as db:
        return {v.video_id: v for v in db.query(ShowVideo).filter_by(show_id=show_id)}


@pytest.mark.media
def test_sync_files_new_videos_in_season_folders(env, show, listing, downloads, tmp_path):
    listing["entries"] = [entry("a"), entry("b")]
    asyncio.run(show_sync.run_sync(show))
    got = rows(env, show)
    assert {v.state for v in got.values()} == {ShowVideoState.FILED}
    assert sorted(v.episode for v in got.values()) == [1, 2]
    names = sorted(os.listdir(tmp_path / "Alpha" / "Season 01"))
    assert "Alpha - S01E01 - Title a.mp4" in names
    with env() as db:
        assert db.query(Download).filter(Download.show_id == show).count() == 2
        assert json.loads(db.query(Download).first().options)["quality"] == "best"
        assert db.query(ShowSource).first().first_synced_at is not None
    assert not [p for p in os.listdir(tmp_path / "Alpha" / ".pending") if p.startswith("sync-")]


@pytest.mark.media
def test_second_sync_downloads_nothing_new(env, show, listing, downloads):
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(show))
    asyncio.run(show_sync.run_sync(show))
    assert downloads.seen == ["https://x.example/a"]


@pytest.mark.media
def test_failed_video_is_retried_next_sync(env, show, listing, downloads):
    listing["entries"] = [entry("a")]
    downloads.fail.add("a")
    asyncio.run(show_sync.run_sync(show))
    assert rows(env, show)["a"].state == ShowVideoState.FAILED
    downloads.fail.clear()
    asyncio.run(show_sync.run_sync(show))
    got = rows(env, show)
    assert len(got) == 1 and got["a"].state == ShowVideoState.FILED


def test_reaper_marks_downloading_as_failed(env, show):
    with env() as db:
        db.add(ShowVideo(show_id=show, video_id="x", title="x", state="downloading"))
        db.add(ShowVideo(show_id=show, video_id="y", title="y", state="filed"))
        db.commit()
    show_sync.reap_orphans()
    got = rows(env, show)
    assert (got["x"].state, got["y"].state) == ("failed", "filed")


def test_missing_show_folder_stops_sync_with_error(env, show, listing, downloads, tmp_path):
    with env() as db:
        s = db.get(Show, show)
        s.folder = str(tmp_path / "gone" / "deeper" / "Alpha")
        db.commit()
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(show))
    assert downloads.seen == [] and rows(env, show) == {}
    assert "folder" in show_sync.snapshot(show)["error"].lower()
    assert not show_sync.sync_active(show)
    assert not (tmp_path / "gone").exists()


@pytest.mark.media
def test_a_missing_base_folder_is_created_when_its_own_parent_is_in_use(
    env, show, listing, downloads, tmp_path
):
    with env() as db:
        db.get(Show, show).folder = str(tmp_path / "shows" / "Fresh")
        db.commit()
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(show))
    assert rows(env, show)["a"].state == ShowVideoState.FILED
    assert (tmp_path / "shows" / "Fresh").is_dir()


def test_a_missing_base_folder_under_an_empty_mount_point_is_refused(
    env, show, listing, downloads, tmp_path
):
    (tmp_path / "mnt").mkdir()
    with env() as db:
        db.get(Show, show).folder = str(tmp_path / "mnt" / "shows" / "Fresh")
        db.commit()
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(show))
    assert downloads.seen == [] and not (tmp_path / "mnt" / "shows").exists()
    assert "folder" in show_sync.snapshot(show)["error"].lower()


def test_a_show_with_records_and_a_missing_folder_is_not_recreated(
    env, show, listing, downloads, tmp_path
):
    with env() as db:
        db.get(Show, show).folder = str(tmp_path / "shows" / "Fresh")
        db.add(ShowVideo(show_id=show, video_id="x", title="x", season=1, episode=1, state="filed"))
        db.commit()
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(show))
    assert downloads.seen == [] and not (tmp_path / "shows").exists()


def test_a_redownload_that_turns_out_unavailable_frees_its_number(
    env, show, listing, downloads, tmp_path
):
    (tmp_path / "Alpha" / "kept.txt").write_text("x")
    with env() as db:
        db.add(
            ShowVideo(
                show_id=show,
                source_id=db.query(ShowSource).first().id,
                video_id="a",
                title="a",
                season=1,
                episode=3,
                state=ShowVideoState.FAILED,
            )
        )
        db.commit()
    listing["entries"] = [entry("a")]
    downloads.fail.add("a")
    downloads.errors["a"] = "ERROR: [youtube] a: Private video. Sign in"
    asyncio.run(show_sync.run_sync(show))
    row = rows(env, show)["a"]
    assert row.state == ShowVideoState.SKIPPED
    assert (row.season, row.episode) == (None, None)


@pytest.mark.media
def test_a_new_shows_folder_is_created_when_its_parent_exists(
    env, show, listing, downloads, tmp_path
):
    with env() as db:
        db.get(Show, show).folder = str(tmp_path / "Fresh")
        db.commit()
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(show))
    assert rows(env, show)["a"].state == ShowVideoState.FILED


@pytest.mark.media
def test_first_sync_latest_marks_older_skipped(env, show, listing, downloads):
    with env() as db:
        src = db.query(ShowSource).first()
        src.kind, src.first_sync_mode, src.first_sync_value = "channel", "latest", "1"
        db.commit()
    listing["entries"] = [entry("new"), entry("old")]
    asyncio.run(show_sync.run_sync(show))
    got = rows(env, show)
    assert (got["new"].state, got["old"].state) == ("filed", "skipped")
    assert got["old"].episode is None


def test_listing_error_marks_nothing_and_reports(env, show, monkeypatch, downloads):
    def boom(url, *, shorts, live):
        raise show_listing.ListingError("That link could not be read.")

    monkeypatch.setattr(show_listing, "list_entries", boom)
    asyncio.run(show_sync.run_sync(show))
    assert rows(env, show) == {}
    assert "could not be read" in show_sync.snapshot(show)["error"]
    with env() as db:
        assert db.query(ShowSource).first().first_synced_at is None


def test_snapshot_reports_progress_of_a_running_sync(env, show):
    with env() as db:
        d = Download(url="u", output_dir="/x", status="running", progress=42.0, show_id=show)
        db.add(d)
        db.flush()
        db.add(
            ShowVideo(show_id=show, video_id="p", title="P", state="downloading", download_id=d.id)
        )
        db.commit()
        vid = db.query(ShowVideo).first().id
    show_sync._active.add(show)
    show_sync._runs[show] = show_sync.Run(video_ids=[vid])
    snap = show_sync.snapshot(show)
    assert snap["active"] is True and snap["total"] == 1 and snap["done"] == 0
    assert snap["videos"][0]["progress"] == 42.0


def _twelve(env, show, statuses):
    ids = []
    with env() as db:
        for n, status in enumerate(statuses):
            d = Download(url=f"u{n}", output_dir="/x", status=status, progress=50.0, show_id=show)
            db.add(d)
            db.flush()
            v = ShowVideo(
                show_id=show, video_id=f"p{n}", title=f"P{n}", state="downloading", download_id=d.id
            )
            db.add(v)
            db.flush()
            ids.append(v.id)
        db.commit()
    show_sync._active.add(show)
    show_sync._runs[show] = show_sync.Run(video_ids=ids)


@pytest.mark.parametrize("finished", [["completed", "failed", "cancelled"], ["completed"] * 4])
def test_snapshot_counts_finished_downloads_while_the_batch_is_still_downloading(
    env, show, finished
):
    _twelve(env, show, finished + ["running", "running"] + ["pending"] * (10 - len(finished)))
    snap = show_sync.snapshot(show)
    assert snap["total"] == 12 and snap["done"] == len(finished)
    assert len(snap["videos"]) == 2
    assert snap["queued"] == 10 - len(finished)


@pytest.mark.media
def test_filing_runs_off_the_event_loop(env, show, listing, downloads, monkeypatch):
    import threading

    seen = []
    real = show_sync._finish
    monkeypatch.setattr(
        show_sync, "_finish", lambda *a: (seen.append(threading.current_thread()), real(*a))
    )
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(show))
    assert seen and seen[0] is not threading.main_thread()


@pytest.mark.media
def test_each_filed_video_is_committed_before_the_next(env, show, listing, downloads, monkeypatch):
    real = show_sync.show_files.file_video
    calls = []

    def flaky(db, s, v, path):
        calls.append(v.video_id)
        if len(calls) == 2:
            raise RuntimeError("stop")
        return real(db, s, v, path)

    monkeypatch.setattr(show_sync.show_files, "file_video", flaky)
    listing["entries"] = [entry("a"), entry("b")]
    with pytest.raises(RuntimeError):
        asyncio.run(show_sync.run_sync(show))
    got = rows(env, show)
    assert (got["a"].state, got["b"].state) == (ShowVideoState.FILED, ShowVideoState.FAILED)
    assert got["a"].path and os.path.isfile(got["a"].path)


def test_stale_staging_is_swept_and_staging_removed(env, show, listing, downloads, tmp_path):
    pending = tmp_path / "Alpha" / ".pending"
    (pending / "sync-old").mkdir(parents=True)
    (pending / "sync-old" / "x.mp4.part").write_bytes(b"p")
    (pending / "sync-stale").mkdir()
    (pending / "sync-stale" / "clip.mp4").write_bytes(b"c")
    (pending / "sync-held").mkdir()
    held_file = pending / "sync-held" / "clip.mp4"
    held_file.write_bytes(b"c")
    with env() as db:
        db.add(ShowVideo(show_id=show, video_id="h", title="h", state="held", path=str(held_file)))
        db.commit()
    listing["entries"] = []
    asyncio.run(show_sync.run_sync(show))
    assert sorted(p.name for p in pending.iterdir() if p.name.startswith("sync-")) == ["sync-held"]


def test_cancel_while_listing_creates_nothing(env, show, downloads, tmp_path, monkeypatch):
    def cancelling(url, *, shorts, live):
        show_sync.cancel_sync(show)
        return [entry("a")]

    monkeypatch.setattr(show_listing, "list_entries", cancelling)
    asyncio.run(show_sync.run_sync(show))
    assert rows(env, show) == {} and downloads.seen == []
    pending = tmp_path / "Alpha" / ".pending"
    assert not pending.exists() or not [p for p in pending.iterdir() if p.name.startswith("sync-")]
    assert not show_sync.sync_active(show)


def test_an_error_inside_a_sync_releases_the_show(env, show, monkeypatch):
    def boom(url, *, shorts, live):
        raise RuntimeError("boom")

    monkeypatch.setattr(show_listing, "list_entries", boom)
    with pytest.raises(RuntimeError):
        asyncio.run(show_sync.run_sync(show))
    assert not show_sync.sync_active(show) and not show_sync._locks[show].locked()
    assert "unexpected" in show_sync.snapshot(show)["error"]


def test_empty_folder_of_a_show_with_records_is_not_synced_into(
    env, show, listing, downloads, tmp_path
):
    with env() as db:
        db.add(ShowVideo(show_id=show, video_id="x", title="x", season=1, episode=1, state="filed"))
        db.commit()
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(show))
    assert downloads.seen == [] and os.listdir(tmp_path / "Alpha") == []
    assert "folder" in show_sync.snapshot(show)["error"].lower()


def test_the_show_stays_locked_until_every_download_has_stopped(
    env, show, listing, downloads, monkeypatch
):
    finished = []

    async def fake(download_id, max_concurrent=2):
        if not finished and download_id == min(d for (d,) in _download_ids(env, show)):
            raise RuntimeError("one download blew up")
        await asyncio.sleep(0.05)
        finished.append(download_id)

    monkeypatch.setattr(show_sync, "run_download", fake)
    listing["entries"] = [entry("a"), entry("b")]
    asyncio.run(show_sync.run_sync(show))
    assert len(finished) == 1
    assert {v.state for v in rows(env, show).values()} == {ShowVideoState.FAILED}


def _download_ids(env, show_id):
    with env() as db:
        return db.query(Download.id).filter(Download.show_id == show_id).all()


@pytest.mark.media
def test_finished_download_rows_are_pruned_at_the_next_sync(env, show, listing, downloads):
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(show))
    first = _download_ids(env, show)
    assert len(first) == 1
    listing["entries"] = [entry("a"), entry("b")]
    asyncio.run(show_sync.run_sync(show))
    got = _download_ids(env, show)
    assert len(got) == 1
    assert rows(env, show)["a"].download_id is None
    assert rows(env, show)["b"].download_id == got[0][0]


def test_downloads_are_indexed_by_show():
    assert any(c.name == "show_id" for i in Download.__table__.indexes for c in i.columns)


@pytest.mark.media
def test_a_failed_video_says_why_and_a_retry_clears_it(env, show, listing, downloads):
    listing["entries"] = [entry("a")]
    downloads.fail.add("a")
    asyncio.run(show_sync.run_sync(show))
    assert "did not finish" in rows(env, show)["a"].last_error
    downloads.fail.clear()
    asyncio.run(show_sync.run_sync(show))
    assert rows(env, show)["a"].last_error is None


@pytest.mark.parametrize(
    ("error", "reason"),
    [
        ("ERROR: [youtube] a: Private video. Sign in", "private"),
        ("ERROR: [youtube] a: Video unavailable", "unavailable"),
        ("ERROR: [youtube] a: This video has been removed by the uploader", "removed"),
        ("ERROR: [youtube] a: The uploader's account has been terminated", "terminated"),
        ("ERROR: [youtube] a: Join this channel to get access", "members"),
    ],
)
def test_a_video_gone_for_good_is_skipped_and_never_retried(
    env, show, listing, downloads, error, reason
):
    listing["entries"] = [entry("a")]
    downloads.fail.add("a")
    downloads.errors["a"] = f"[yt-dlp 1] exited with code 1\n\n{error}"
    asyncio.run(show_sync.run_sync(show))
    row = rows(env, show)["a"]
    assert row.state == ShowVideoState.SKIPPED
    assert reason in row.last_error
    downloads.fail.clear()
    asyncio.run(show_sync.run_sync(show))
    assert rows(env, show)["a"].state == ShowVideoState.SKIPPED
    assert downloads.seen == ["https://x.example/a"]


@pytest.mark.parametrize(
    "error",
    [
        "ERROR: unable to download video data: HTTP Error 503",
        "ERROR: [youtube] a: Unable to connect",
        "ERROR: [youtube] a: Video unavailable. Not made available in your country",
        "ERROR: [youtube] a: This video is not available from your location",
        "ERROR: [youtube] a: Video unavailable. Blocked in your region",
        "WARNING: Private video list ignored",
        None,
    ],
)
def test_a_passing_failure_stays_failed(env, show, listing, downloads, error):
    listing["entries"] = [entry("a")]
    downloads.fail.add("a")
    downloads.errors["a"] = error
    asyncio.run(show_sync.run_sync(show))
    assert rows(env, show)["a"].state == ShowVideoState.FAILED


@pytest.mark.media
def test_a_filing_error_is_the_reason(env, show, listing, downloads, monkeypatch):
    def broken(db, s, v, path):
        raise OSError("disk full")

    monkeypatch.setattr(show_sync.show_files, "file_video", broken)
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(show))
    assert "could not be moved" in rows(env, show)["a"].last_error


def test_the_reaper_says_the_restart_interrupted_it(env, show):
    with env() as db:
        db.add(ShowVideo(show_id=show, video_id="x", title="x", state="downloading"))
        db.commit()
    show_sync.reap_orphans()
    assert "restart" in rows(env, show)["x"].last_error


@pytest.fixture
def video_show(env, tmp_path):
    folder = tmp_path / "Clips"
    folder.mkdir()
    with env() as db:
        s = Show(name="Clips", folder=str(folder))
        s.sources.append(
            ShowSource(
                url="https://x.example/watch?v=a",
                kind="video",
                title="Title a",
                season_rule="fixed",
                season_number=7,
            )
        )
        db.add(s)
        db.commit()
        return s.id


@pytest.mark.media
def test_a_video_source_files_its_one_video_into_the_chosen_season(
    env, video_show, listing, downloads, tmp_path
):
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(video_show))
    got = rows(env, video_show)
    assert list(got) == ["a"]
    assert (got["a"].state, got["a"].season, got["a"].episode) == (ShowVideoState.FILED, 7, 1)
    assert "Clips - S07E01 - Title a.mp4" in os.listdir(tmp_path / "Clips" / "Season 07")


@pytest.mark.media
def test_a_video_source_holds_for_review_and_syncs_once(env, video_show, listing, downloads):
    with env() as db:
        db.query(ShowSource).update({"hold_for_review": True})
        db.commit()
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(video_show))
    asyncio.run(show_sync.run_sync(video_show))
    assert rows(env, video_show)["a"].state == ShowVideoState.HELD
    assert downloads.seen == ["https://x.example/a"]


@pytest.mark.parametrize("state", [ShowVideoState.REJECTED, ShowVideoState.DELETED])
def test_a_video_source_never_fetches_a_video_the_owner_removed(
    env, video_show, listing, downloads, state
):
    with env() as db:
        db.add(ShowVideo(show_id=video_show, video_id="a", title="a", state=state))
        db.commit()
    listing["entries"] = [entry("a")]
    asyncio.run(show_sync.run_sync(video_show))
    assert downloads.seen == []
    assert rows(env, video_show)["a"].state == state


def test_an_unavailable_video_source_reports_the_listing_error(
    env, video_show, downloads, monkeypatch
):
    def gone(url, *, shorts, live):
        raise show_listing.ListingError("That link could not be read.")

    monkeypatch.setattr(show_listing, "list_entries", gone)
    asyncio.run(show_sync.run_sync(video_show))
    assert rows(env, video_show) == {}
    assert "could not be read" in show_sync.snapshot(video_show)["error"]
