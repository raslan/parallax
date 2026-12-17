import os

import pytest
from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import artwork, show_files, show_health, show_renumber, show_sync

FILED = ShowVideoState.FILED


@pytest.fixture(autouse=True)
def _no_frames(monkeypatch):
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])
    show_sync._active.clear()


def build(db, folder, *, rule="fixed", number=3, titled=None):
    show = Show(name="Alpha", folder=str(folder))
    show.sources.append(
        ShowSource(url="u", kind="playlist", title="P", season_rule=rule, season_number=number)
    )
    db.add(show)
    db.flush()
    db.add(
        ShowSeason(show_id=show.id, season=number, key=f"source:{show.sources[0].id}", title=titled)
    )
    db.commit()
    return show


def seed(db, show, tmp_path, episode, *, state=FILED, season=None, source=True):
    season = season or show.sources[0].season_number
    v = ShowVideo(
        show_id=show.id,
        source_id=show.sources[0].id if source else None,
        video_id=f"s{season}e{episode}{state}",
        title=f"T{episode}",
        upload_date=f"2025-01-{episode:02d}",
        season=season,
        episode=episode,
        section="videos",
        state=state,
    )
    db.add(v)
    db.flush()
    if state == FILED:
        src = tmp_path / "stage" / f"{season}-{episode}.mp4"
        src.parent.mkdir(exist_ok=True)
        src.write_bytes(b"clip")
        (tmp_path / "stage" / f"{season}-{episode}.en.srt").write_text("sub")
        show_files.file_video(db, show, v, str(src))
    elif state == ShowVideoState.HELD:
        held = tmp_path / "held" / f"h{episode}.mp4"
        held.parent.mkdir(exist_ok=True)
        held.write_bytes(b"held")
        v.path = str(held)
    elif state == ShowVideoState.MISSING:
        v.path = os.path.join(show.folder, f"Season {season:02d}", f"gone{episode}.mp4")
    db.commit()
    return v


@pytest.fixture
def env(fs_db, tmp_path):
    folder = tmp_path / "Alpha"
    folder.mkdir()
    with fs_db() as db:
        show = build(db, folder)
        for e in (1, 2):
            seed(db, show, tmp_path, e)
        (folder / "Season 03" / "folder.jpg").write_bytes(b"art")
        show_id = show.id
    return fs_db, show_id, tmp_path


def tree(show):
    return sorted(
        os.path.relpath(os.path.join(d, f), show.folder)
        for d, _, fs in os.walk(show.folder)
        for f in fs
    )


def rows(db, show):
    return {
        v.video_id: (v.season, v.episode, v.state, v.path)
        for v in db.query(ShowVideo).filter_by(show_id=show.id)
    }


def pick(db, show_id):
    show = db.get(Show, show_id)
    return show, show.sources[0]


def test_preview_counts_and_changes_nothing(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        seed(db, show, tmp, 3, state=ShowVideoState.MISSING)
        seed(db, show, tmp, 4, state=ShowVideoState.HELD)
        seed(db, show, tmp, 5, state=ShowVideoState.DELETED)
        before = (tree(show), rows(db, show))
        got = show_renumber.preview(db, show, source, 5)
        assert (got.season, got.to, got.renamed, got.files, got.held, got.records) == (
            3,
            5,
            3,
            2,
            1,
            1,
        )
        assert got.refusal is None
        assert (tree(show), rows(db, show)) == before


def test_renumber_renames_folder_files_nfos_and_records(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        got = show_renumber.renumber(db, show, source, 5)
        assert (got.renamed, got.files) == (2, 2)
        names = tree(show)
        assert names == [
            "Season 05/Alpha - S05E01 - T1.en.srt",
            "Season 05/Alpha - S05E01 - T1.mp4",
            "Season 05/Alpha - S05E01 - T1.nfo",
            "Season 05/Alpha - S05E02 - T2.en.srt",
            "Season 05/Alpha - S05E02 - T2.mp4",
            "Season 05/Alpha - S05E02 - T2.nfo",
            "Season 05/folder.jpg",
            "Season 05/season.nfo",
            "tvshow.nfo",
        ]
        base = os.path.join(show.folder, "Season 05")
        assert "<season>5</season>" in open(f"{base}/Alpha - S05E02 - T2.nfo").read()
        assert "<episode>2</episode>" in open(f"{base}/Alpha - S05E02 - T2.nfo").read()
        season_nfo = open(f"{base}/season.nfo").read()
        assert "<seasonnumber>5</seasonnumber>" in season_nfo
        assert "Season 5" in season_nfo
        for v in db.query(ShowVideo).filter_by(show_id=show.id):
            assert v.season == 5 and os.path.isfile(v.path)
            assert "Season 05" in v.path
        assert [(s.season, s.key) for s in db.query(ShowSeason)] == [(5, f"source:{source.id}")]
        assert source.season_number == 5
    with fs_db() as db:
        assert db.get(Show, show_id).sources[0].season_number == 5


def test_a_custom_season_title_stays_in_the_season_nfo(fs_db, tmp_path):
    folder = tmp_path / "Alpha"
    folder.mkdir()
    with fs_db() as db:
        show = build(db, folder, titled="Specials")
        seed(db, show, tmp_path, 1)
        show_renumber.renumber(db, show, show.sources[0], 4)
        nfo = open(os.path.join(show.folder, "Season 04", "season.nfo")).read()
        assert "Specials" in nfo and "<seasonnumber>4</seasonnumber>" in nfo


def test_held_files_stay_and_the_record_follows_the_new_number(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        held = seed(db, show, tmp, 3, state=ShowVideoState.HELD)
        path = held.path or ""
        show_renumber.renumber(db, show, source, 5)
        db.refresh(held)
        assert (held.season, held.episode, held.path) == (5, 3, path)
        assert os.path.isfile(path)


def test_tombstones_are_renumbered_as_records_and_a_missing_path_follows(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        seed(db, show, tmp, 3, state=ShowVideoState.MISSING)
        seed(db, show, tmp, 4, state=ShowVideoState.DELETED)
        seed(db, show, tmp, 5, state=ShowVideoState.SKIPPED)
        got = show_renumber.renumber(db, show, source, 5)
        assert got.records == 2
        got_rows = rows(db, show)
        assert got_rows["s3e4deleted"][:3] == (5, 4, ShowVideoState.DELETED)
        assert got_rows["s3e5skipped"][:3] == (5, 5, ShowVideoState.SKIPPED)
        missing = got_rows["s3e3missing"]
        assert missing[:3] == (5, 3, ShowVideoState.MISSING)
        assert missing[3] == os.path.join(show.folder, "Season 05", "Alpha - S05E03 - T3.mp4")
        assert not os.path.exists(missing[3])


def test_a_cuts_source_renumbers_the_season_it_owns(fs_db, tmp_path):
    folder = tmp_path / "Alpha"
    folder.mkdir()
    with fs_db() as db:
        show = build(db, folder, rule="cuts", number=2)
        seed(db, show, tmp_path, 1)
        got = show_renumber.renumber(db, show, show.sources[0], 6)
        assert got.renamed == 1
        assert os.path.isfile(os.path.join(folder, "Season 06", "Alpha - S06E01 - T1.mp4"))


def test_a_taken_target_is_refused_with_a_pointer_to_move(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        seed(db, show, tmp, 1, season=7, source=False)
        before = (tree(show), rows(db, show))
        got = show_renumber.preview(db, show, source, 7)
        assert got.refusal and "Move" in got.refusal and "season 7" in got.refusal.lower()
        with pytest.raises(show_health.MoveError, match="Move"):
            show_renumber.renumber(db, show, source, 7)
        assert (tree(show), rows(db, show)) == before


def test_a_season_row_or_another_sources_claim_blocks_the_target(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        db.add(ShowSeason(show_id=show.id, season=8, key="moved:8"))
        show.sources.append(
            ShowSource(url="v", kind="playlist", title="Q", season_rule="fixed", season_number=9)
        )
        db.commit()
        for n in (8, 9):
            with pytest.raises(show_health.MoveError, match="in use"):
                show_renumber.renumber(db, show, source, n)
        assert source.season_number == 3


def test_an_existing_folder_at_the_target_is_never_overwritten(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        os.makedirs(os.path.join(show.folder, "Season 05"))
        before = tree(show)
        with pytest.raises(show_health.MoveError, match="Season 05"):
            show_renumber.renumber(db, show, source, 5)
        assert tree(show) == before


def test_a_download_in_the_season_or_a_lost_file_refuses(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        busy = seed(db, show, tmp, 3, state=ShowVideoState.DOWNLOADING)
        with pytest.raises(show_health.MoveError, match="downloading"):
            show_renumber.renumber(db, show, source, 5)
        db.delete(busy)
        db.commit()
        v = db.query(ShowVideo).filter_by(episode=1).one()
        os.remove(v.path)
        with pytest.raises(show_health.MoveError, match="not where Parallax filed"):
            show_renumber.renumber(db, show, source, 5)


def test_a_source_without_a_fixed_or_cuts_rule_or_a_season_is_refused(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        source.season_rule = "year"
        with pytest.raises(show_health.MoveError, match="fixed"):
            show_renumber.renumber(db, show, source, 5)
        db.rollback()
        source.season_rule = "fixed"
        db.query(ShowSeason).delete()
        db.commit()
        with pytest.raises(show_health.MoveError, match="no season"):
            show_renumber.renumber(db, show, source, 5)


def test_the_same_number_changes_nothing(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        before = tree(show)
        got = show_renumber.renumber(db, show, source, 3)
        assert (got.renamed, got.refusal) == (0, None)
        assert tree(show) == before


def test_a_rename_failure_puts_everything_back(env, monkeypatch):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        before_tree, before_rows = tree(show), rows(db, show)
        before_nfo = open(os.path.join(show.folder, "Season 03/Alpha - S03E01 - T1.nfo")).read()
        real, calls = show_files.shutil.move, []

        def flaky(a, b):
            calls.append(a)
            if len(calls) == 6:
                raise OSError("disk full")
            return real(a, b)

        monkeypatch.setattr(show_files.shutil, "move", flaky)
        monkeypatch.setattr(show_renumber.shutil, "move", flaky)
        with pytest.raises(OSError):
            show_renumber.renumber(db, show, source, 5)
        monkeypatch.setattr(show_files.shutil, "move", real)
        monkeypatch.setattr(show_renumber.shutil, "move", real)
        assert len(calls) >= 6
        assert tree(show) == before_tree
        assert open(os.path.join(show.folder, "Season 03/Alpha - S03E01 - T1.nfo")).read() == (
            before_nfo
        )
        assert "Season 5" not in open(os.path.join(show.folder, "Season 03/season.nfo")).read()
    with fs_db() as db:
        show = db.get(Show, show_id)
        assert rows(db, show) == before_rows
        assert show.sources[0].season_number == 3
        assert [s.season for s in db.query(ShowSeason)] == [3]


def test_a_running_move_refuses_and_releases_nothing_it_did_not_take(env):
    fs_db, show_id, tmp = env
    with fs_db() as db:
        show, source = pick(db, show_id)
        show_health._running.add(show_id)
        try:
            with pytest.raises(show_health.MoveError, match="already running"):
                show_renumber.renumber(db, show, source, 5)
            assert "already running" in (show_renumber.preview(db, show, source, 5).refusal or "")
        finally:
            show_health._running.discard(show_id)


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
    with Session(engine) as s:
        show = build(s, folder)
        for e in (1, 2):
            seed(s, show, tmp_path, e)
        show_id, sid = show.id, show.sources[0].id
    yield show_id, sid
    wipe()


def url(show_id, sid):
    return f"/api/shows/{show_id}/sources/{sid}"


def test_default_patch_still_refuses_a_number_change(client, api):
    show_id, sid = api
    r = client.patch(url(show_id, sid), json={"season_number": 5})
    assert r.status_code == 409 and "fixed" in r.json()["detail"]
    r = client.patch(url(show_id, sid), json={"season_number": 5, "move_existing": False})
    assert r.status_code == 409


def test_patch_with_move_existing_renumbers_and_saves_other_settings(client, api, engine):
    show_id, sid = api
    r = client.patch(
        url(show_id, sid),
        json={"season_number": 5, "move_existing": True, "hold_for_review": True},
    )
    assert r.status_code == 200, r.text
    assert r.json()["season_number"] == 5 and r.json()["hold_for_review"] is True
    with Session(engine) as s:
        folder = s.query(Show.folder).filter_by(id=show_id).scalar()
        assert all(v.season == 5 for v in s.query(ShowVideo).filter_by(show_id=show_id))
        assert os.path.isdir(os.path.join(folder, "Season 05"))
        assert not os.path.exists(os.path.join(folder, "Season 03"))
    shown = client.get(f"/api/shows/{show_id}").json()
    assert shown["sources"][0]["season_number"] == 5


def test_patch_refuses_a_taken_number_a_rule_change_and_a_running_sync(client, api):
    show_id, sid = api
    body = {"season_number": 5, "move_existing": True}
    show_sync._active.add(show_id)
    try:
        r = client.patch(url(show_id, sid), json=body)
        assert r.status_code == 409 and "syncing" in r.json()["detail"]
    finally:
        show_sync._active.discard(show_id)
    r = client.patch(url(show_id, sid), json={**body, "season_rule": "cuts"})
    assert r.status_code == 409
    show_health._running.add(show_id)
    try:
        assert client.patch(url(show_id, sid), json=body).status_code == 409
    finally:
        show_health._running.discard(show_id)


def test_patch_with_a_number_already_in_use_points_to_move(client, api, engine):
    show_id, sid = api
    with Session(engine) as s:
        s.add(ShowSeason(show_id=show_id, season=6, key="moved:6"))
        s.commit()
    r = client.patch(url(show_id, sid), json={"season_number": 6, "move_existing": True})
    assert r.status_code == 409 and "Move" in r.json()["detail"]


def test_preview_route_counts_and_reports_refusals(client, api, engine):
    show_id, sid = api
    r = client.get(f"{url(show_id, sid)}/renumber-preview", params={"season_number": 5})
    assert r.status_code == 200
    assert r.json() == {
        "season": 3,
        "to": 5,
        "renamed": 2,
        "files": 2,
        "held": 0,
        "records": 0,
        "refusal": None,
    }
    show_sync._active.add(show_id)
    try:
        r = client.get(f"{url(show_id, sid)}/renumber-preview", params={"season_number": 5})
        assert r.status_code == 200 and "syncing" in r.json()["refusal"]
    finally:
        show_sync._active.discard(show_id)
    with Session(engine) as s:
        s.add(ShowSeason(show_id=show_id, season=6, key="moved:6"))
        s.commit()
    r = client.get(f"{url(show_id, sid)}/renumber-preview", params={"season_number": 6})
    assert "Move" in r.json()["refusal"]
    assert (
        client.get(f"{url(show_id, 0)}/renumber-preview", params={"season_number": 5}).status_code
        == 404
    )
