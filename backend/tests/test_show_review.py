import asyncio
import os
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy.orm import Session

from app.models.download import Download, DownloadStatus
from app.models.show import Show, ShowSource, ShowVideo, ShowVideoState
from app.services import artwork, common, show_listing, show_review, show_sync
from app.services.show_listing import Entry


@pytest.fixture(autouse=True)
def _no_frames(monkeypatch):
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])


@pytest.fixture
def env(fs_db, monkeypatch):
    monkeypatch.setattr(show_sync, "SessionLocal", fs_db)
    show_sync._active.clear()
    show_sync._runs.clear()
    return fs_db


def entry(vid):
    return Entry(vid, f"Title {vid}", f"https://x.example/{vid}", 1, 60.0, None, "Up", "videos")


@pytest.fixture
def held_show(env, tmp_path, monkeypatch):
    """A show whose source holds for review, synced once with two videos."""
    folder = tmp_path / "Alpha"
    folder.mkdir()
    with env() as db:
        s = Show(name="Alpha", folder=str(folder))
        s.sources.append(
            ShowSource(
                url="https://x.example/list",
                kind="playlist",
                title="P",
                season_number=1,
                hold_for_review=True,
            )
        )
        db.add(s)
        db.commit()
        show_id = s.id
    entries = [entry("a"), entry("b")]
    monkeypatch.setattr(show_listing, "list_entries", lambda url, *, shorts, live: list(entries))

    async def fake_download(download_id, max_concurrent=2):
        with env() as db:
            d = db.get(Download, download_id)
            path = os.path.join(d.output_dir, f"{d.title}.mp4")
            Path(path).write_bytes(b"clip")
            Path(path[:-4] + ".en.srt").write_text("sub")
            d.status, d.output_path = DownloadStatus.COMPLETED, path
            db.commit()

    monkeypatch.setattr(show_sync, "run_download", fake_download)
    asyncio.run(show_sync.run_sync(show_id))
    return show_id


def held(env, show_id):
    with env() as db:
        return {v.video_id: v for v in db.query(ShowVideo).filter_by(show_id=show_id)}


@pytest.mark.media
def test_held_source_leaves_file_in_pending(env, held_show, tmp_path):
    got = held(env, held_show)
    assert {v.state for v in got.values()} == {ShowVideoState.HELD}
    assert [(v.season, v.episode) for v in got.values()] == [(1, 1), (1, 2)]
    for v in got.values():
        assert os.path.isfile(v.path)
        assert os.path.commonpath([v.path, str(tmp_path / "Alpha" / ".pending")]).endswith(
            ".pending"
        )
    assert not (tmp_path / "Alpha" / "Season 01").exists()


@pytest.mark.media
def test_held_files_survive_the_next_sync(env, held_show, monkeypatch):
    monkeypatch.setattr(show_listing, "list_entries", lambda url, *, shorts, live: [])
    asyncio.run(show_sync.run_sync(held_show))
    for v in held(env, held_show).values():
        assert os.path.isfile(v.path)


def _approve(env, show_id, video_id, **kw):
    with env() as db:
        show = db.get(Show, show_id)
        v = db.query(ShowVideo).filter_by(show_id=show_id, video_id=video_id).one()
        done = show_review.approve(db, show, v, season=kw.get("season"), episode=kw.get("episode"))
        return SimpleNamespace(state=done.state, season=done.season, episode=done.episode)


@pytest.mark.media
def test_approve_moves_renames_and_writes_nfo(env, held_show, tmp_path):
    old = held(env, held_show)["a"].path
    v = _approve(env, held_show, "a")
    assert v.state == ShowVideoState.FILED
    final = tmp_path / "Alpha" / "Season 01" / "Alpha - S01E01 - Title a.mp4"
    assert final.is_file() and not os.path.exists(old)
    assert final.with_suffix(".nfo").is_file()
    assert (tmp_path / "Alpha" / "Season 01" / "Alpha - S01E01 - Title a.en.srt").is_file()


@pytest.mark.media
def test_approve_with_changed_season_and_episode(env, held_show, tmp_path):
    v = _approve(env, held_show, "a", season=4, episode=9)
    assert (v.season, v.episode) == (4, 9)
    assert (tmp_path / "Alpha" / "Season 04" / "Alpha - S04E09 - Title a.mp4").is_file()


@pytest.mark.media
def test_approve_into_taken_slot_is_conflict(env, held_show):
    with pytest.raises(show_review.SlotTaken):
        _approve(env, held_show, "a", season=1, episode=2)
    assert held(env, held_show)["a"].state == ShowVideoState.HELD


@pytest.mark.media
def test_approve_into_a_deleted_videos_slot_is_conflict(env, held_show):
    with env() as db:
        db.add(
            ShowVideo(
                show_id=held_show,
                video_id="old",
                title="o",
                season=3,
                episode=1,
                state=ShowVideoState.DELETED,
            )
        )
        db.commit()
    with pytest.raises(show_review.SlotTaken):
        _approve(env, held_show, "a", season=3, episode=1)
    assert held(env, held_show)["a"].state == ShowVideoState.HELD


@pytest.mark.media
def test_reject_deletes_file_and_is_never_downloaded_again(env, held_show, monkeypatch, tmp_path):
    path = held(env, held_show)["a"].path
    folder = os.path.dirname(path)
    with env() as db:
        v = db.query(ShowVideo).filter_by(show_id=held_show, video_id="a").one()
        out = show_review.reject(db, db.get(Show, held_show), v)
        assert (out.state, out.path) == (ShowVideoState.REJECTED, None)
    assert not os.path.exists(path) and not os.path.exists(path[:-4] + ".en.srt")
    assert os.path.isfile(held(env, held_show)["b"].path)
    assert os.path.isdir(folder)

    seen = []

    async def spy(download_id, max_concurrent=2):
        seen.append(download_id)

    monkeypatch.setattr(show_sync, "run_download", spy)
    asyncio.run(show_sync.run_sync(held_show))
    assert seen == [] and held(env, held_show)["a"].state == ShowVideoState.REJECTED


@pytest.mark.media
def test_rejecting_the_last_file_removes_its_staging_folder(env, held_show):
    got = held(env, held_show)
    folder = os.path.dirname(got["a"].path)
    with env() as db:
        show = db.get(Show, held_show)
        for v in db.query(ShowVideo).filter_by(show_id=held_show):
            show_review.reject(db, show, v)
    assert not os.path.exists(folder)


@pytest.mark.media
def test_approve_all_files_every_held_video(env, held_show, tmp_path):
    with env() as db:
        assert show_review.approve_all(db, db.get(Show, held_show)) == (2, [])
    assert {v.state for v in held(env, held_show).values()} == {ShowVideoState.FILED}
    assert len(os.listdir(tmp_path / "Alpha" / "Season 01")) >= 4


@pytest.mark.media
def test_approve_all_with_ids_approves_only_those(env, held_show):
    with env() as db:
        only = db.query(ShowVideo).filter_by(video_id="b").one().id
        assert show_review.approve_all(db, db.get(Show, held_show), [only]) == (1, [])
    got = held(env, held_show)
    assert (got["a"].state, got["b"].state) == (ShowVideoState.HELD, ShowVideoState.FILED)


@pytest.mark.media
def test_approve_all_reports_the_videos_it_could_not_file(env, held_show):
    with env() as db:
        b = db.query(ShowVideo).filter_by(video_id="b").one()
        db.add(
            ShowVideo(
                show_id=held_show,
                video_id="taken",
                title="t",
                season=b.season,
                episode=b.episode,
                state=ShowVideoState.FILED,
            )
        )
        db.commit()
        done, skipped = show_review.approve_all(db, db.get(Show, held_show))
        assert (done, skipped) == (1, [b.id])
        assert {v.state for v in db.query(ShowVideo)} == {
            ShowVideoState.FILED,
            ShowVideoState.HELD,
        }


@pytest.mark.media
def test_rejecting_keeps_a_sibling_whose_name_starts_with_the_same_stem(env, held_show):
    with env() as db:
        a = db.query(ShowVideo).filter_by(video_id="a").one()
        b = db.query(ShowVideo).filter_by(video_id="b").one()
        folder = os.path.dirname(a.path)
        a_path = os.path.join(folder, "Part 1.mp4")
        b_path = os.path.join(folder, "Part 1. Intro.mp4")
        os.replace(a.path, a_path)
        os.replace(b.path, b_path)
        Path(folder, "Part 1. Intro.en.srt").write_text("sub")
        Path(folder, "Part 1.en.srt").write_text("sub")
        a.path, b.path = a_path, b_path
        db.commit()
        show_review.reject(db, db.get(Show, held_show), a)
    assert os.path.isfile(b_path) and os.path.isfile(os.path.join(folder, "Part 1. Intro.en.srt"))
    assert not os.path.exists(a_path)
    assert not os.path.exists(os.path.join(folder, "Part 1.en.srt"))


@pytest.mark.media
def test_a_number_below_one_is_refused(env, held_show):
    with pytest.raises(show_review.InvalidNumber):
        _approve(env, held_show, "a", season=0)
    with pytest.raises(show_review.InvalidNumber):
        _approve(env, held_show, "a", episode=-1)
    assert held(env, held_show)["a"].state == ShowVideoState.HELD


def test_pending_is_ignored_by_scanner(tmp_path):
    assert common.is_ignored_dir(os.path.basename(str(tmp_path / ".pending")))


@pytest.fixture
def api_show(client, engine, tmp_path):
    folder = tmp_path / "Beta"
    (folder / ".pending" / "sync-x").mkdir(parents=True)
    with Session(engine) as s:
        for model in (ShowVideo, ShowSource, Show):
            s.query(model).delete()
        show = Show(name="Beta", folder=str(folder))
        show.sources.append(ShowSource(url="u", kind="playlist"))
        s.add(show)
        s.flush()
        for n in (1, 2):
            f = folder / ".pending" / "sync-x" / f"{n}.mp4"
            f.write_bytes(b"clip")
            s.add(
                ShowVideo(
                    show_id=show.id,
                    video_id=f"v{n}",
                    title=f"T{n}",
                    season=1,
                    episode=n,
                    path=str(f),
                    state=ShowVideoState.HELD,
                )
            )
        s.commit()
        ids = [v.id for v in s.query(ShowVideo).order_by(ShowVideo.id)]
        return show.id, ids


def test_approve_route_files_the_video_and_conflicts_return_409(client, api_show):
    show_id, (first, second) = api_show
    base = f"/api/shows/{show_id}/videos"
    taken = client.post(f"{base}/{first}/approve", json={"season": 1, "episode": 2})
    assert taken.status_code == 409
    ok = client.post(f"{base}/{first}/approve", json={"season": 2, "episode": 5})
    assert ok.status_code == 200 and ok.json()["state"] == "filed"
    assert (ok.json()["season"], ok.json()["episode"]) == (2, 5)
    again = client.post(f"{base}/{first}/approve", json={})
    assert again.status_code == 409
    assert client.post(f"{base}/99999/approve", json={}).status_code == 404
    gone = client.post(f"{base}/{second}/reject")
    assert gone.status_code == 200 and gone.json()["state"] == "rejected"


def test_approve_all_route_takes_optional_ids(client, api_show):
    show_id, (first, second) = api_show
    url = f"/api/shows/{show_id}/review/approve-all"
    assert client.post(url, json={"video_ids": [first]}).json() == {"approved": 1, "skipped": []}
    assert client.post(url, json={}).json() == {"approved": 1, "skipped": []}
    assert client.post(url, json={}).json() == {"approved": 0, "skipped": []}


def test_approve_route_reports_a_file_that_cannot_be_moved(client, api_show, monkeypatch):
    from app.services import show_files

    def broken(*a, **k):
        raise OSError("disk gone")

    monkeypatch.setattr(show_files, "file_video", broken)
    show_id, (first, _) = api_show
    got = client.post(f"/api/shows/{show_id}/videos/{first}/approve", json={})
    assert got.status_code == 500 and "could not be moved" in got.json()["detail"]
    held_now = client.get(f"/api/shows/{show_id}/videos", params={"state": "held"}).json()
    assert first in [v["id"] for v in held_now]


def test_approve_route_refuses_a_number_below_one(client, api_show):
    show_id, (first, _) = api_show
    url = f"/api/shows/{show_id}/videos/{first}/approve"
    assert client.post(url, json={"season": 0}).status_code == 422
    assert client.post(url, json={"episode": -3}).status_code == 422


@pytest.mark.media
def test_reject_keeps_the_other_held_file_when_the_show_folder_is_a_symlink(
    env, held_show, tmp_path
):
    link = tmp_path / "Link"
    link.symlink_to(tmp_path / "Alpha")
    real = str(tmp_path / "Alpha")
    with env() as db:
        db.get(Show, held_show).folder = str(link)
        for v in db.query(ShowVideo).filter_by(show_id=held_show):
            v.path = v.path.replace(real, str(link))
        db.commit()
        a = db.query(ShowVideo).filter_by(show_id=held_show, video_id="a").one()
        show_review.reject(db, db.get(Show, held_show), a)
    assert os.path.isfile(held(env, held_show)["b"].path)


@pytest.mark.media
def test_reject_spares_a_held_neighbours_subtitle_when_the_folder_is_a_symlink(
    env, held_show, tmp_path
):
    link = tmp_path / "Link"
    link.symlink_to(tmp_path / "Alpha")
    real = str(tmp_path / "Alpha")
    with env() as db:
        db.get(Show, held_show).folder = str(link)
        b = db.query(ShowVideo).filter_by(show_id=held_show, video_id="b").one()
        for v in db.query(ShowVideo).filter_by(show_id=held_show):
            v.path = v.path.replace(real, str(link))
        folder = os.path.dirname(b.path)
        neighbour = os.path.join(folder, "Title a.x.mp4")
        for suffix in (".mp4", ".srt"):
            open(neighbour[:-4] + suffix, "w").close()
        b.path = neighbour
        db.commit()
        a = db.query(ShowVideo).filter_by(show_id=held_show, video_id="a").one()
        show_review.reject(db, db.get(Show, held_show), a)
    assert os.path.isfile(os.path.join(folder, "Title a.x.srt"))
