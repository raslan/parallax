import asyncio
import os
import shutil
from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from app.models.download import Download, DownloadStatus
from app.models.show import Show, ShowSource, ShowVideo, ShowVideoState
from app.services import artwork, show_health, show_listing, show_records, show_sync
from app.services.show_listing import Entry


@pytest.fixture(autouse=True)
def env(fs_db, monkeypatch):
    monkeypatch.setattr(show_sync, "SessionLocal", fs_db)
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])
    show_sync._active.clear()
    show_sync._runs.clear()
    show_health._last_run.clear()
    return fs_db


@pytest.fixture
def listing(monkeypatch):
    state = {"entries": []}
    monkeypatch.setattr(
        show_listing, "list_entries", lambda url, *, shorts, live: list(state["entries"])
    )
    return state


@pytest.fixture
def downloads(monkeypatch):
    seen = []

    async def fake(download_id, max_concurrent=2):
        with show_sync.SessionLocal() as db:
            d = db.get(Download, download_id)
            seen.append(d.url)
            path = os.path.join(d.output_dir, f"{d.title}.mp4")
            Path(path).write_bytes(b"clip")
            d.status, d.output_path = DownloadStatus.COMPLETED, path
            db.commit()

    monkeypatch.setattr(show_sync, "run_download", fake)
    return seen


def entry(vid):
    return Entry(vid, f"Title {vid}", f"https://x.example/{vid}", 1, 60.0, None, "Up", "videos")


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


@pytest.fixture
def synced(env, show, listing, downloads):
    """A show with videos a and b filed."""
    listing["entries"] = [entry("a"), entry("b")]
    asyncio.run(show_sync.run_sync(show))
    return show


def rows(env, show_id):
    with env() as db:
        return {v.video_id: v for v in db.query(ShowVideo).filter_by(show_id=show_id)}


def refresh(env, show_id):
    with env() as db:
        return [v.video_id for v in show_health.refresh_missing(db, db.get(Show, show_id))]


@pytest.mark.media
def test_file_removed_outside_marks_missing(env, synced):
    os.remove(rows(env, synced)["a"].path)
    assert refresh(env, synced) == ["a"]
    got = rows(env, synced)
    assert (got["a"].state, got["b"].state) == (ShowVideoState.MISSING, ShowVideoState.FILED)


@pytest.mark.media
def test_missing_is_not_downloaded_by_sync(env, synced, listing, downloads):
    os.remove(rows(env, synced)["a"].path)
    asyncio.run(show_sync.run_sync(synced))
    assert downloads == ["https://x.example/a", "https://x.example/b"]
    assert rows(env, synced)["a"].state == ShowVideoState.MISSING


@pytest.mark.media
def test_reappearing_file_restores_filed(env, synced):
    path = rows(env, synced)["a"].path
    os.rename(path, path + ".away")
    refresh(env, synced)
    os.rename(path + ".away", path)
    refresh(env, synced)
    assert rows(env, synced)["a"].state == ShowVideoState.FILED


@pytest.mark.media
def test_missing_show_folder_marks_nothing(env, synced, tmp_path):
    os.rename(tmp_path / "Alpha", tmp_path / "unmounted")
    assert refresh(env, synced) == []
    assert {v.state for v in rows(env, synced).values()} == {ShowVideoState.FILED}


@pytest.mark.media
def test_empty_show_folder_marks_nothing(env, synced, tmp_path):
    shutil.rmtree(tmp_path / "Alpha")
    (tmp_path / "Alpha").mkdir()
    assert refresh(env, synced) == []
    assert {v.state for v in rows(env, synced).values()} == {ShowVideoState.FILED}


@pytest.mark.media
def test_delete_keeps_record_and_reserves_number(env, synced):
    path = rows(env, synced)["b"].path
    with env() as db:
        v = db.query(ShowVideo).filter_by(show_id=synced, video_id="b").one()
        done = show_health.delete_video(db, db.get(Show, synced), v)
        assert done.state == ShowVideoState.DELETED
    assert not os.path.exists(path)
    assert not os.path.exists(os.path.splitext(path)[0] + ".nfo")
    got = rows(env, synced)["b"]
    assert (got.season, got.episode) == (1, 2)
    with env() as db:
        assert show_records.next_episode(db, synced, 1) == 3


@pytest.mark.media
def test_deleted_video_is_not_downloaded_again(env, synced, listing, downloads):
    with env() as db:
        v = db.query(ShowVideo).filter_by(show_id=synced, video_id="b").one()
        show_health.delete_video(db, db.get(Show, synced), v)
    del downloads[:]
    asyncio.run(show_sync.run_sync(synced))
    assert downloads == []
    assert rows(env, synced)["b"].state == ShowVideoState.DELETED


@pytest.mark.media
def test_delete_refuses_a_file_outside_the_show(env, synced, tmp_path):
    outside = tmp_path / "other.mp4"
    outside.write_bytes(b"x")
    with env() as db:
        v = db.query(ShowVideo).filter_by(show_id=synced, video_id="b").one()
        v.path = str(outside)
        db.commit()
        with pytest.raises(show_health.HealthError):
            show_health.delete_video(db, db.get(Show, synced), v)
    assert outside.exists()


@pytest.mark.media
def test_redownload_keeps_season_and_episode(env, synced, listing, downloads):
    os.remove(rows(env, synced)["a"].path)
    refresh(env, synced)
    with env() as db:
        v = db.query(ShowVideo).filter_by(show_id=synced, video_id="a").one()
        done = show_health.redownload(db, db.get(Show, synced), v)
        assert done.state == ShowVideoState.FAILED
    del downloads[:]
    asyncio.run(show_sync.run_sync(synced))
    assert downloads == ["https://x.example/a"]
    got = rows(env, synced)["a"]
    assert (got.state, got.season, got.episode) == (ShowVideoState.FILED, 1, 1)
    assert os.path.isfile(got.path) and "S01E01" in got.path


@pytest.mark.media
def test_redownload_without_a_source_is_refused(env, synced):
    os.remove(rows(env, synced)["a"].path)
    refresh(env, synced)
    with env() as db:
        v = db.query(ShowVideo).filter_by(show_id=synced, video_id="a").one()
        v.source_id = None
        db.commit()
        with pytest.raises(show_health.HealthError, match="source"):
            show_health.redownload(db, db.get(Show, synced), v)
    assert rows(env, synced)["a"].state == ShowVideoState.MISSING


@pytest.mark.media
def test_redownload_is_refused_when_another_video_holds_its_slot(env, synced):
    with env() as db:
        a = db.query(ShowVideo).filter_by(show_id=synced, video_id="a").one()
        show_health.delete_video(db, db.get(Show, synced), a)
        db.add(
            ShowVideo(
                show_id=synced,
                video_id="new",
                title="n",
                season=a.season,
                episode=a.episode,
                state=ShowVideoState.FILED,
            )
        )
        db.commit()
        with pytest.raises(show_health.HealthError, match="taken"):
            show_health.redownload(db, db.get(Show, synced), a)
    assert rows(env, synced)["a"].state == ShowVideoState.DELETED


@pytest.mark.media
def test_delete_outside_the_show_folder_says_so(env, synced, tmp_path):
    with env() as db:
        db.get(Show, synced).folder = str(tmp_path / "Elsewhere")
        v = db.query(ShowVideo).filter_by(show_id=synced, video_id="a").one()
        with pytest.raises(show_health.HealthError, match="outside the show folder"):
            show_health.delete_video(db, db.get(Show, synced), v)


@pytest.mark.media
def test_redownload_of_a_filed_video_is_refused(env, synced):
    with env() as db:
        v = db.query(ShowVideo).filter_by(show_id=synced, video_id="a").one()
        with pytest.raises(show_health.HealthError):
            show_health.redownload(db, db.get(Show, synced), v)


@pytest.mark.media
def test_forget_frees_record(env, synced, listing, downloads):
    os.remove(rows(env, synced)["b"].path)
    refresh(env, synced)
    with env() as db:
        v = db.query(ShowVideo).filter_by(show_id=synced, video_id="b").one()
        show_health.forget(db, db.get(Show, synced), v)
    assert "b" not in rows(env, synced)
    with env() as db:
        assert show_records.next_episode(db, synced, 1) == 2
    del downloads[:]
    asyncio.run(show_sync.run_sync(synced))
    assert downloads == ["https://x.example/b"]


@pytest.mark.media
def test_forget_of_a_filed_video_is_refused(env, synced):
    with env() as db:
        v = db.query(ShowVideo).filter_by(show_id=synced, video_id="a").one()
        with pytest.raises(show_health.HealthError):
            show_health.forget(db, db.get(Show, synced), v)


def test_routes_delete_redownload_forget(client, engine, tmp_path):
    folder = tmp_path / "Beta"
    folder.mkdir()
    ids = []
    with Session(engine) as s:
        for model in (ShowVideo, ShowSource, Show):
            s.query(model).delete()
        show = Show(name="Beta", folder=str(folder))
        show.sources.append(ShowSource(url="u", kind="playlist"))
        s.add(show)
        s.flush()
        for n in (1, 2):
            f = folder / f"{n}.mp4"
            f.write_bytes(b"clip")
            v = ShowVideo(
                show_id=show.id,
                source_id=show.sources[0].id,
                video_id=f"v{n}",
                title=f"T{n}",
                season=1,
                episode=n,
                path=str(f),
                state=ShowVideoState.FILED,
            )
            s.add(v)
            s.flush()
            ids.append(v.id)
        s.commit()
        show_id = show.id
    base = f"/api/shows/{show_id}"
    os.remove(folder / "1.mp4")
    assert client.get(base).json()["missing_count"] == 1
    states = {v["id"]: v["state"] for v in client.get(f"{base}/videos").json()}
    assert states == {ids[0]: "missing", ids[1]: "filed"}
    assert client.post(f"{base}/videos/{ids[1]}/forget").status_code == 409
    assert client.post(f"{base}/videos/{ids[1]}/delete").json()["state"] == "deleted"
    assert not (folder / "2.mp4").exists()
    assert client.post(f"{base}/videos/{ids[0]}/redownload").json()["state"] == "failed"
    assert client.post(f"{base}/videos/{ids[1]}/forget").status_code == 204
    assert [v["id"] for v in client.get(f"{base}/videos").json()] == [ids[0]]
    assert client.post(f"{base}/videos/99999/delete").status_code == 404


def test_route_redownload_without_a_source_is_409(client, engine, tmp_path):
    with Session(engine) as s:
        for model in (ShowVideo, ShowSource, Show):
            s.query(model).delete()
        show = Show(name="Gamma", folder=str(tmp_path))
        s.add(show)
        s.flush()
        v = ShowVideo(
            show_id=show.id,
            video_id="v",
            title="T",
            season=1,
            episode=1,
            state=ShowVideoState.DELETED,
        )
        s.add(v)
        s.commit()
        show_id, video_id = show.id, v.id
    r = client.post(f"/api/shows/{show_id}/videos/{video_id}/redownload")
    assert r.status_code == 409 and "source" in r.json()["detail"]


@pytest.mark.media
def test_delete_leaves_a_longer_titled_siblings_subtitles(env, show, listing, downloads):
    listing["entries"] = [entry("a"), entry("b")]
    asyncio.run(show_sync.run_sync(show))
    with env() as db:
        v = db.query(ShowVideo).filter_by(show_id=show, video_id="a").one()
        stem = os.path.splitext(v.path)[0]
        Path(stem + ".en.srt").write_text("mine")
        Path(stem + ".Bar.srt").write_text("not mine")
        Path(stem + ".Bar.mp4").write_bytes(b"sibling")
        show_health.delete_video(db, db.get(Show, show), v)
        assert not os.path.exists(stem + ".en.srt")
        assert os.path.exists(stem + ".Bar.srt") and os.path.exists(stem + ".Bar.mp4")


@pytest.mark.media
def test_throttled_refresh_skips_the_file_checks_within_the_window(env, synced):
    show_health._last_run.clear()
    with env() as db:
        show = db.get(Show, synced)
        assert show_health.refresh_missing(db, show, throttle=True) == []
        os.remove(rows(env, synced)["a"].path)
        assert show_health.refresh_missing(db, show, throttle=True) == []
        assert [v.video_id for v in show_health.refresh_missing(db, show)] == ["a"]


@pytest.mark.media
def test_an_empty_season_folder_marks_nothing_missing(env, synced, tmp_path):
    season = tmp_path / "Alpha" / "Season 01"
    shutil.rmtree(season)
    season.mkdir()
    assert refresh(env, synced) == []
    assert {v.state for v in rows(env, synced).values()} == {ShowVideoState.FILED}


@pytest.mark.media
def test_a_missing_season_folder_marks_nothing_missing(env, synced, tmp_path):
    shutil.rmtree(tmp_path / "Alpha" / "Season 01")
    assert refresh(env, synced) == []


@pytest.mark.media
def test_a_failed_video_can_be_forgotten(env, synced):
    with env() as db:
        v = db.query(ShowVideo).filter_by(show_id=synced, video_id="a").one()
        v.state = ShowVideoState.FAILED
        db.commit()
        show_health.forget(db, db.get(Show, synced), v)
    assert "a" not in rows(env, synced)


def _bulk_show(engine, tmp_path, name):
    folder = tmp_path / name
    folder.mkdir()
    with Session(engine) as s:
        show = Show(name=name, folder=str(folder))
        show.sources.append(ShowSource(url="u", kind="playlist"))
        s.add(show)
        s.flush()
        ids = {}
        for n, state in enumerate(("filed", "missing", "deleted", "failed"), 1):
            path = None
            if state == "filed":
                path = folder / f"{n}.mp4"
                path.write_bytes(b"clip")
            v = ShowVideo(
                show_id=show.id,
                source_id=show.sources[0].id,
                video_id=f"{name}{n}",
                title=f"T{n}",
                season=1,
                episode=n,
                path=str(path) if path else None,
                state=getattr(ShowVideoState, state.upper()),
            )
            s.add(v)
            s.flush()
            ids[state] = v.id
        s.commit()
        return show.id, ids


def test_bulk_routes_report_done_and_skipped(client, engine, tmp_path):
    show_id, ids = _bulk_show(engine, tmp_path, "BulkA")
    other_id, other = _bulk_show(engine, tmp_path, "BulkB")
    base = f"/api/shows/{show_id}/bulk"
    everything = [*ids.values(), other["missing"], 999999]

    r = client.post(f"{base}/forget", json={"video_ids": everything}).json()
    assert r["done"] == [ids["missing"], ids["deleted"], ids["failed"]]
    assert r["skipped"] == [ids["filed"], other["missing"], 999999]

    r = client.post(f"{base}/delete", json={"video_ids": everything}).json()
    assert r["done"] == [ids["filed"]]
    assert ids["missing"] in r["skipped"] and other["missing"] in r["skipped"]
    assert not (tmp_path / "BulkA" / "1.mp4").exists()

    states = {v["id"]: v["state"] for v in client.get(f"/api/shows/{other_id}/videos").json()}
    assert states[other["missing"]] == "missing"


def test_bulk_redownload_skips_wrong_states_and_other_shows(client, engine, tmp_path):
    show_id, ids = _bulk_show(engine, tmp_path, "BulkC")
    _, other = _bulk_show(engine, tmp_path, "BulkD")
    r = client.post(
        f"/api/shows/{show_id}/bulk/redownload",
        json={"video_ids": [ids["filed"], ids["missing"], ids["deleted"], other["missing"]]},
    ).json()
    assert r["done"] == [ids["missing"], ids["deleted"]]
    assert r["skipped"] == [ids["filed"], other["missing"]]
    states = {v["id"]: v["state"] for v in client.get(f"/api/shows/{show_id}/videos").json()}
    assert states[ids["missing"]] == states[ids["deleted"]] == "failed"


def test_bulk_route_for_an_unknown_show_is_404(client):
    assert client.post("/api/shows/99999/bulk/forget", json={"video_ids": [1]}).status_code == 404


def test_bulk_skips_refused_videos_and_keeps_going(client, engine, tmp_path):
    folder = tmp_path / "BulkE"
    folder.mkdir()
    outside = tmp_path / "elsewhere.mp4"
    outside.write_bytes(b"clip")
    with Session(engine) as s:
        show = Show(name="BulkE", folder=str(folder))
        show.sources.append(ShowSource(url="u", kind="playlist"))
        s.add(show)
        s.flush()
        src = show.sources[0].id

        def add(n, state, *, source=src, path=None, episode=None):
            v = ShowVideo(
                show_id=show.id,
                source_id=source,
                video_id=f"e{n}",
                title=f"T{n}",
                season=1,
                episode=episode or n,
                path=path,
                state=state,
            )
            s.add(v)
            s.flush()
            return v.id

        sourceless = add(1, ShowVideoState.DELETED, source=None)
        clashed = add(2, ShowVideoState.MISSING)
        add(3, ShowVideoState.FAILED, episode=2)
        fetchable = add(4, ShowVideoState.MISSING)
        stray = add(5, ShowVideoState.FILED, path=str(outside))
        s.commit()
        show_id = show.id

    r = client.post(
        f"/api/shows/{show_id}/bulk/redownload",
        json={"video_ids": [sourceless, clashed, fetchable]},
    ).json()
    assert r == {"done": [fetchable], "skipped": [sourceless, clashed]}

    r = client.post(f"/api/shows/{show_id}/bulk/delete", json={"video_ids": [stray]}).json()
    assert r == {"done": [], "skipped": [stray]}
    assert outside.exists()
