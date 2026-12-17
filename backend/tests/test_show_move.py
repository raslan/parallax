import os

import pytest
from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import artwork, show_files, show_health, show_move, show_sync


@pytest.fixture(autouse=True)
def _no_frames(monkeypatch):
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])
    show_sync._active.clear()


@pytest.fixture
def env(fs_db, tmp_path):
    folder = tmp_path / "Alpha"
    folder.mkdir()
    with fs_db() as db:
        s = Show(name="Alpha", folder=str(folder))
        s.sources.append(ShowSource(url="u", kind="playlist", title="P", season_number=1))
        db.add(s)
        db.commit()
        show_id = s.id
    return fs_db, show_id, tmp_path


def seed(db, show, tmp_path, season, episode, *, state=ShowVideoState.FILED, section="videos"):
    v = ShowVideo(
        show_id=show.id,
        source_id=show.sources[0].id,
        video_id=f"s{season}e{episode}",
        title=f"T{season}x{episode}",
        upload_date=f"2025-01-{episode:02d}",
        season=season,
        episode=episode,
        section=section,
        state=state,
    )
    db.add(v)
    db.flush()
    if db.query(ShowSeason).filter_by(show_id=show.id, season=season).first() is None:
        db.add(ShowSeason(show_id=show.id, season=season, key=f"k{season}"))
    if state == ShowVideoState.FILED:
        src = tmp_path / "stage" / f"{season}-{episode}.mp4"
        src.parent.mkdir(exist_ok=True)
        src.write_bytes(b"clip")
        (tmp_path / "stage" / f"{season}-{episode}.en.srt").write_text("sub")
        show_files.file_video(db, show, v, str(src))
    db.commit()
    return v


def tree(show):
    return sorted(
        os.path.relpath(os.path.join(d, f), show.folder)
        for d, _, fs in os.walk(show.folder)
        for f in fs
    )


def rows(db, show):
    return {
        v.video_id: (v.season, v.episode) for v in db.query(ShowVideo).filter_by(show_id=show.id)
    }


def test_move_to_new_season_closes_the_gap(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        for e in range(1, 6):
            seed(db, show, tmp, 1, e)
        pick = db.query(ShowVideo).filter_by(video_id="s1e2").one()
        got = show_move.move_videos(db, show, [pick.id], None)
        assert (got.season, got.moved, got.renumbered) == (2, 1, 3)
        assert rows(db, show) == {
            "s1e1": (1, 1),
            "s1e2": (2, 1),
            "s1e3": (1, 2),
            "s1e4": (1, 3),
            "s1e5": (1, 4),
        }
        names = tree(show)
        assert "Season 02/Alpha - S02E01 - T1x2.mp4" in names
        assert "Season 02/Alpha - S02E01 - T1x2.en.srt" in names
        assert "Season 02/season.nfo" in names
        assert "Season 01/Alpha - S01E02 - T1x3.mp4" in names
        assert "Season 01/Alpha - S01E02 - T1x3.nfo" in names
        assert not any("S01E05" in n for n in names)
        nfo = open(os.path.join(show.folder, "Season 01/Alpha - S01E04 - T1x5.nfo")).read()
        assert "<episode>4</episode>" in nfo
        moved = open(os.path.join(show.folder, "Season 02/Alpha - S02E01 - T1x2.nfo")).read()
        assert "<season>2</season>" in moved
        row = db.query(ShowVideo).filter_by(video_id="s1e2").one()
        assert os.path.isfile(row.path)


def test_move_to_existing_season_goes_after_its_episodes(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        seed(db, show, tmp, 1, 1)
        seed(db, show, tmp, 1, 2)
        seed(db, show, tmp, 2, 1)
        seed(db, show, tmp, 2, 2)
        ids = [db.query(ShowVideo).filter_by(video_id=f"s1e{n}").one().id for n in (1, 2)]
        got = show_move.move_videos(db, show, ids[::-1], 2)
        assert (got.season, got.moved, got.renumbered) == (2, 2, 0)
        assert rows(db, show)["s1e1"] == (2, 3)
        assert rows(db, show)["s1e2"] == (2, 4)
        assert db.query(ShowSeason).filter_by(show_id=show.id, season=1).first() is None
        assert not os.path.exists(os.path.join(show.folder, "Season 01"))


def test_cut_moves_the_video_and_every_later_one(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        for e in range(1, 6):
            seed(db, show, tmp, 1, e)
        seed(db, show, tmp, 1, 6, state=ShowVideoState.MISSING)
        pick = db.query(ShowVideo).filter_by(video_id="s1e3").one()
        got = show_move.cut_here(db, show, pick.id)
        assert (got.season, got.moved, got.renumbered) == (2, 4, 0)
        got_rows = rows(db, show)
        assert got_rows["s1e2"] == (1, 2)
        assert [got_rows[f"s1e{n}"] for n in (3, 4, 5, 6)] == [(2, n) for n in (1, 2, 3, 4)]


def test_rename_failure_rolls_everything_back(env, monkeypatch):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        for e in range(1, 5):
            seed(db, show, tmp, 1, e)
        before_tree, before_rows = tree(show), rows(db, show)
        before_nfo = open(os.path.join(show.folder, "Season 01/Alpha - S01E03 - T1x3.nfo")).read()
        pick = db.query(ShowVideo).filter_by(video_id="s1e1").one()
        real, calls = show_files.shutil.move, []

        def flaky(a, b):
            calls.append(a)
            if len(calls) == 5:
                raise OSError("disk full")
            return real(a, b)

        monkeypatch.setattr(show_files.shutil, "move", flaky)
        with pytest.raises(OSError):
            show_move.move_videos(db, show, [pick.id], None)
        monkeypatch.setattr(show_files.shutil, "move", real)
        assert len(calls) >= 5
        assert tree(show) == before_tree
        assert not os.path.exists(os.path.join(show.folder, "Season 02"))
        assert (
            open(os.path.join(show.folder, "Season 01/Alpha - S01E03 - T1x3.nfo")).read()
            == before_nfo
        )
    with fs_db() as db:
        assert rows(db, db.get(Show, show_id)) == before_rows
        assert db.query(ShowSeason).filter_by(show_id=show_id, season=2).first() is None


@pytest.mark.parametrize(
    "state",
    [
        ShowVideoState.HELD,
        ShowVideoState.DOWNLOADING,
        ShowVideoState.MISSING,
        ShowVideoState.DELETED,
        ShowVideoState.FAILED,
    ],
)
def test_only_filed_videos_can_be_moved(env, state):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        seed(db, show, tmp, 1, 1)
        bad = seed(db, show, tmp, 1, 2, state=state)
        good = db.query(ShowVideo).filter_by(video_id="s1e1").one()
        with pytest.raises(show_move.MoveError):
            show_move.move_videos(db, show, [good.id, bad.id], None)
        assert rows(db, show)["s1e1"] == (1, 1)


def test_refuses_a_target_that_does_not_exist_or_holds_a_pick(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        v = seed(db, show, tmp, 1, 1)
        with pytest.raises(show_move.NotFound):
            show_move.move_videos(db, show, [v.id], 9)
        with pytest.raises(show_move.MoveError):
            show_move.move_videos(db, show, [v.id], 1)


def test_section_season_is_a_target_and_the_kind_stays(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        short = seed(db, show, tmp, 5, 1, section="shorts")
        seed(db, show, tmp, 1, 1)
        db.query(ShowSeason).filter_by(show_id=show.id, season=5).one().key = "section:shorts"
        db.commit()
        plain = db.query(ShowVideo).filter_by(video_id="s1e1").one()
        show_move.move_videos(db, show, [plain.id], 5)
        show_move.move_videos(db, show, [short.id], None)
        assert db.get(ShowVideo, short.id).section == "shorts"
        assert db.get(ShowVideo, short.id).season == 6
        assert db.get(ShowVideo, plain.id).section == "videos"


def test_new_season_skips_numbers_a_source_claims(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        show.sources.append(
            ShowSource(url="o", kind="playlist", title="O", season_number=2, position=1)
        )
        v = seed(db, show, tmp, 1, 1)
        assert show_move.move_videos(db, show, [v.id], None).season == 3


@pytest.mark.parametrize(
    "state", [ShowVideoState.HELD, ShowVideoState.FAILED, ShowVideoState.DELETED]
)
def test_cut_carries_later_records_without_files(env, state):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        for e in (1, 2):
            seed(db, show, tmp, 1, e)
        seed(db, show, tmp, 1, 3, state=state)
        pick = db.query(ShowVideo).filter_by(video_id="s1e2").one()
        got = show_move.cut_here(db, show, pick.id)
        assert got.moved == 2
        assert rows(db, show)["s1e3"] == (2, 2)
        assert db.query(ShowVideo).filter_by(video_id="s1e3").one().state == state


def test_a_downloading_video_in_the_season_blocks_the_move(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        v = seed(db, show, tmp, 1, 1)
        seed(db, show, tmp, 1, 2, state=ShowVideoState.DOWNLOADING)
        with pytest.raises(show_move.MoveError, match="downloading"):
            show_move.move_videos(db, show, [v.id], None)


def test_a_missing_file_among_the_renumbered_ones_is_a_409_not_a_crash(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        for e in (1, 2, 3):
            seed(db, show, tmp, 1, e)
        os.remove(db.query(ShowVideo).filter_by(video_id="s1e3").one().path)
        first = db.query(ShowVideo).filter_by(video_id="s1e1").one()
        before = tree(show)
        with pytest.raises(show_move.MoveError, match="not where"):
            show_move.move_videos(db, show, [first.id], None)
        assert tree(show) == before


def test_a_year_season_show_moves_into_a_numbered_season(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        show.sources[0].season_rule = "year"
        a, _ = seed(db, show, tmp, 2024, 1), seed(db, show, tmp, 2024, 2)
        got = show_move.move_videos(db, show, [a.id], None)
        assert got.season == 1
        assert rows(db, show) == {"s2024e1": (1, 1), "s2024e2": (2024, 1)}
        assert os.path.isfile(db.get(ShowVideo, a.id).path)


def test_a_second_move_on_the_same_show_is_refused_and_the_lock_is_released(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        v = seed(db, show, tmp, 1, 1)
        w = seed(db, show, tmp, 1, 2)
        show_health._running.add(show.id)
        try:
            with pytest.raises(show_move.MoveError, match="already running"):
                show_move.move_videos(db, show, [v.id], None)
            with pytest.raises(show_move.MoveError, match="already running"):
                show_move.cut_here(db, show, v.id)
        finally:
            show_health._running.discard(show.id)
        with pytest.raises(show_move.NotFound):
            show_move.move_videos(db, show, [v.id], 9)
        assert show.id not in show_health._running
        show_move.move_videos(db, show, [w.id], None)


@pytest.fixture
def api(client, engine, tmp_path):
    def wipe():
        with Session(engine) as s:
            s.query(ShowVideo).delete()
            s.query(ShowSeason).delete()
            s.query(ShowSource).delete()
            s.query(Show).delete()
            s.commit()

    wipe()
    folder = tmp_path / "Beta"
    folder.mkdir()
    made = client.post("/api/shows", json={"name": "Beta", "folder": str(folder)}).json()
    with Session(engine) as s:
        show = s.get(Show, made["id"])
        show.sources.append(ShowSource(url="u", kind="playlist", title="P", season_number=1))
        s.commit()
        for e in (1, 2, 3):
            seed(s, show, tmp_path, 1, e)
        ids = {v.video_id: v.id for v in s.query(ShowVideo).filter_by(show_id=show.id)}
    yield made["id"], ids
    wipe()


def test_move_route_returns_the_new_season(client, api):
    show_id, ids = api
    r = client.post(
        f"/api/shows/{show_id}/videos/move", json={"video_ids": [ids["s1e1"]], "season": None}
    )
    assert r.json() == {
        "season": 2,
        "moved": 1,
        "renumbered": 2,
        "sources": [1],
        "shifted": [1],
        "emptied": [],
    }


def test_cut_route_moves_the_rest(client, api):
    show_id, ids = api
    r = client.post(f"/api/shows/{show_id}/videos/cut", json={"video_id": ids["s1e2"]})
    assert r.json() == {
        "season": 2,
        "moved": 2,
        "renumbered": 0,
        "sources": [1],
        "shifted": [],
        "emptied": [],
    }


def test_dry_run_reports_the_move_and_the_cut_without_changing_anything(client, api, engine):
    show_id, ids = api
    with Session(engine) as s:
        before = rows(s, s.get(Show, show_id))
        folder = s.get(Show, show_id).folder
    files = tree(Show(folder=folder))
    mv = client.post(
        f"/api/shows/{show_id}/videos/move",
        json={"video_ids": [ids["s1e2"]], "season": None, "dry_run": True},
    ).json()
    assert mv == {
        "season": 2,
        "moved": 1,
        "renumbered": 1,
        "sources": [1],
        "shifted": [1],
        "emptied": [],
    }
    cut = client.post(
        f"/api/shows/{show_id}/videos/cut", json={"video_id": ids["s1e1"], "dry_run": True}
    ).json()
    assert cut["moved"] == 3 and cut["emptied"] == [1] and cut["season"] == 2
    with Session(engine) as s:
        assert rows(s, s.get(Show, show_id)) == before
        assert s.query(ShowSeason).filter_by(show_id=show_id).count() == 1
    assert tree(Show(folder=folder)) == files


def test_a_season_holding_a_rejected_record_is_not_reported_as_emptied(client, api, engine):
    show_id, ids = api
    with Session(engine) as s:
        show = s.get(Show, show_id)
        s.add(
            ShowVideo(
                show_id=show_id,
                source_id=show.sources[0].id,
                video_id="rej",
                title="R",
                season=1,
                episode=9,
                state=ShowVideoState.REJECTED,
            )
        )
        s.commit()
    body = {"video_ids": list(ids.values()), "season": None, "dry_run": True}
    r = client.post(f"/api/shows/{show_id}/videos/move", json=body).json()
    assert r["emptied"] == []
    real = client.post(f"/api/shows/{show_id}/videos/move", json={**body, "dry_run": False}).json()
    assert real["emptied"] == []


def test_the_other_actions_answer_409_while_a_move_holds_the_show(client, api, engine):
    show_id, ids = api
    base = f"/api/shows/{show_id}"
    show_health._running.add(show_id)
    try:
        vid = ids["s1e1"]
        calls = [
            client.post(f"{base}/videos/{vid}/delete"),
            client.post(f"{base}/videos/{vid}/redownload"),
            client.post(f"{base}/videos/{vid}/forget"),
            client.post(f"{base}/videos/{vid}/approve", json={}),
            client.post(f"{base}/videos/{vid}/reject"),
            client.post(f"{base}/bulk/delete", json={"video_ids": [vid]}),
            client.post(f"{base}/bulk/forget", json={"video_ids": [vid]}),
            client.post(f"{base}/bulk/redownload", json={"video_ids": [vid]}),
            client.post(f"{base}/review/approve-all", json={}),
            client.post(f"{base}/sync"),
            client.delete(base),
        ]
        assert [r.status_code for r in calls] == [409] * len(calls)
    finally:
        show_health._running.discard(show_id)
    assert client.post(f"{base}/videos/{ids['s1e1']}/delete").status_code == 200


def test_a_sync_cannot_claim_a_show_mid_move_and_refresh_marks_nothing(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show = db.get(Show, show_id)
        v = seed(db, show, tmp, 1, 1)
        os.remove(v.path)
        show_health._running.add(show_id)
        try:
            assert show_sync.claim(show_id) is False
            assert show_health.refresh_missing(db, show) == []
        finally:
            show_health._running.discard(show_id)
        assert show_sync.claim(show_id) is True
        assert [x.video_id for x in show_health.refresh_missing(db, show)] == ["s1e1"]


def test_routes_answer_409_while_a_sync_runs_and_404_for_strangers(client, api):
    show_id, ids = api
    body = {"video_ids": [ids["s1e1"]]}
    show_sync._active.add(show_id)
    try:
        assert client.post(f"/api/shows/{show_id}/videos/move", json=body).status_code == 409
        assert (
            client.post(f"/api/shows/{show_id}/videos/cut", json={"video_id": ids["s1e1"]})
        ).status_code == 409
    finally:
        show_sync._active.discard(show_id)
    assert (
        client.post(f"/api/shows/{show_id}/videos/move", json={"video_ids": [0]}).status_code == 404
    )
    assert (
        client.post(f"/api/shows/{show_id}/videos/move", json={"video_ids": []}).status_code == 422
    )


def test_route_answers_409_while_another_move_runs(client, api):
    show_id, ids = api
    show_health._running.add(show_id)
    try:
        r = client.post(f"/api/shows/{show_id}/videos/move", json={"video_ids": [ids["s1e1"]]})
        assert r.status_code == 409
        assert "already running" in r.json()["detail"]
    finally:
        show_health._running.discard(show_id)
