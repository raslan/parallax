import os

import pytest

from app.models.show import Show, ShowSeason, ShowVideo, ShowVideoState
from app.services import show_files, show_health, show_move, show_reorder, show_sync
from app.services.show_move import MoveError
from tests import test_show_move as base

env, api, _no_frames = base.env, base.api, base._no_frames
rows, seed, tree = base.rows, base.seed, base.tree
L = show_reorder.SeasonLayout


def vid(db, show, key):
    return db.query(ShowVideo).filter_by(show_id=show.id, video_id=key).one().id


def seeded(env, count=4, season=1):
    fs_db, show_id, tmp = env
    db = fs_db()
    show = db.get(Show, show_id)
    for e in range(1, count + 1):
        seed(db, show, tmp, season, e)
    return db, show, tmp


def test_swap_two_episodes_renames_files_and_sidecars(env):
    db, show, _ = seeded(env, 3)
    ids = [vid(db, show, f"s1e{e}") for e in (1, 2, 3)]
    got = show_reorder.reorder(db, show, [L(1, [ids[1], ids[0], ids[2]])], [])
    assert got.changed == 2
    assert rows(db, show) == {"s1e1": (1, 2), "s1e2": (1, 1), "s1e3": (1, 3)}
    folder = os.path.join(show.folder, "Season 01")
    names = sorted(os.listdir(folder))
    assert "Alpha - S01E01 - T1x2.mp4" in names
    assert "Alpha - S01E01 - T1x2.en.srt" in names
    assert "Alpha - S01E02 - T1x1.nfo" in names
    assert len(names) == 10
    assert [n for n in os.listdir(show.folder) if n.startswith(".reorder")] == []
    assert "<episode>1</episode>" in open(os.path.join(folder, "Alpha - S01E01 - T1x2.nfo")).read()


def test_shift_moves_the_last_episode_to_the_front(env):
    db, show, _ = seeded(env, 4)
    ids = [vid(db, show, f"s1e{e}") for e in (1, 2, 3, 4)]
    got = show_reorder.reorder(db, show, [L(1, [ids[3], *ids[:3]])], [])
    assert got.changed == 4
    assert rows(db, show) == {"s1e4": (1, 1), "s1e1": (1, 2), "s1e2": (1, 3), "s1e3": (1, 4)}
    for v in db.query(ShowVideo):
        assert os.path.isfile(v.path)
        assert f"S01E{v.episode:02d}" in os.path.basename(v.path)


def test_unchanged_season_is_left_alone(env):
    db, show, _ = seeded(env, 3)
    before = tree(show)
    ids = [vid(db, show, f"s1e{e}") for e in (1, 2, 3)]
    assert show_reorder.reorder(db, show, [L(1, ids)], []).changed == 0
    assert tree(show) == before


def test_cross_season_move_and_new_season(env):
    fs_db, show_id, tmp = env
    db = fs_db()
    show = db.get(Show, show_id)
    for s, n in ((1, 3), (2, 2)):
        for e in range(1, n + 1):
            seed(db, show, tmp, s, e)
    a, b, c = (vid(db, show, f"s1e{e}") for e in (1, 2, 3))
    d, e2 = vid(db, show, "s2e1"), vid(db, show, "s2e2")
    got = show_reorder.reorder(db, show, [L(1, [a, c]), L(2, [d, b]), L(None, [e2])], [])
    assert got.created == [3]
    assert rows(db, show) == {
        "s1e1": (1, 1),
        "s1e3": (1, 2),
        "s2e1": (2, 1),
        "s1e2": (2, 2),
        "s2e2": (3, 1),
    }
    assert os.path.isfile(os.path.join(show.folder, "Season 03", "season.nfo"))
    assert db.query(ShowSeason).filter_by(show_id=show.id, season=3).count() == 1


def test_emptied_season_is_kept_or_removed_on_request(env):
    fs_db, show_id, tmp = env
    db = fs_db()
    show = db.get(Show, show_id)
    seed(db, show, tmp, 1, 1)
    seed(db, show, tmp, 2, 1)
    a, b = vid(db, show, "s1e1"), vid(db, show, "s2e1")
    got = show_reorder.reorder(db, show, [L(1, [a, b]), L(2, [])], [])
    assert got.emptied == [2] and got.removed == []
    assert db.query(ShowSeason).filter_by(show_id=show.id, season=2).count() == 1
    with pytest.raises(MoveError):
        show_reorder.reorder(db, show, [L(1, [a, b]), L(2, [])], [1])
    got = show_reorder.reorder(db, show, [L(1, [a, b]), L(2, [])], [2])
    assert got.removed == [2]
    assert db.query(ShowSeason).filter_by(show_id=show.id, season=2).count() == 0
    assert not os.path.exists(os.path.join(show.folder, "Season 02"))


def test_a_shorts_season_is_kept_and_other_records_hold_their_numbers(env):
    fs_db, show_id, tmp = env
    db = fs_db()
    show = db.get(Show, show_id)
    seed(db, show, tmp, 1, 1)
    seed(db, show, tmp, 1, 3)
    seed(db, show, tmp, 1, 2, state=ShowVideoState.MISSING)
    seed(db, show, tmp, 2, 1, section="shorts")
    seed(db, show, tmp, 2, 2, section="shorts")
    f1, f3 = vid(db, show, "s1e1"), vid(db, show, "s1e3")
    s1, s2 = vid(db, show, "s2e1"), vid(db, show, "s2e2")
    show_reorder.reorder(db, show, [L(1, [f3, f1]), L(2, [s2, s1])], [])
    got = rows(db, show)
    assert got["s1e3"] == (1, 1) and got["s1e1"] == (1, 3) and got["s1e2"] == (1, 2)
    assert got["s2e2"] == (2, 1) and got["s2e1"] == (2, 2)
    assert {v.section for v in db.query(ShowVideo).filter_by(season=2)} == {"shorts"}


def test_dry_run_reports_and_changes_nothing(env):
    db, show, _ = seeded(env, 3)
    before = tree(show)
    ids = [vid(db, show, f"s1e{e}") for e in (1, 2, 3)]
    got = show_reorder.reorder(db, show, [L(1, ids[::-1]), L(None, [])], [], dry_run=True)
    assert got.changed == 2 and got.created == []
    assert tree(show) == before
    assert rows(db, show)["s1e1"] == (1, 1)


def test_a_file_that_is_in_the_way_is_not_overwritten(env):
    db, show, _ = seeded(env, 3)
    stray = os.path.join(show.folder, "Season 01", "Alpha - S01E03 - T1x1.mp4")
    open(stray, "w").write("mine")
    a, b, c = (vid(db, show, f"s1e{e}") for e in (1, 2, 3))
    show_reorder.reorder(db, show, [L(1, [b, c, a])], [])
    assert open(stray).read() == "mine"
    moved = db.get(ShowVideo, a)
    assert moved.path.endswith("T1x1 (2).mp4") and os.path.isfile(moved.path)


def test_validation(env):
    db, show, tmp = seeded(env, 3)
    seed(db, show, tmp, 1, 9, state=ShowVideoState.HELD)
    ids = [vid(db, show, f"s1e{e}") for e in (1, 2, 3)]
    held = vid(db, show, "s1e9")
    for layout in (
        [L(1, ids[:2])],
        [L(1, [*ids, ids[0]])],
        [L(1, [*ids, held])],
        [L(1, ids), L(1, [])],
    ):
        with pytest.raises(MoveError):
            show_reorder.reorder(db, show, layout, [])
    with pytest.raises(show_move.NotFound):
        show_reorder.reorder(db, show, [L(7, ids)], [])
    with pytest.raises(show_move.NotFound):
        show_reorder.reorder(db, show, [L(1, [*ids, 99999])], [])


def test_a_downloading_video_in_a_touched_season_blocks_it(env):
    db, show, tmp = seeded(env, 2)
    seed(db, show, tmp, 1, 9, state=ShowVideoState.DOWNLOADING)
    ids = [vid(db, show, f"s1e{e}") for e in (1, 2)]
    with pytest.raises(MoveError):
        show_reorder.reorder(db, show, [L(1, ids[::-1])], [])


def test_failure_rolls_files_and_records_back(env, monkeypatch):
    db, show, _ = seeded(env, 4)
    before_tree, before_rows = tree(show), rows(db, show)
    ids = [vid(db, show, f"s1e{e}") for e in (1, 2, 3, 4)]
    real, calls = show_files.shutil.move, []

    def flaky(a, b):
        calls.append(a)
        if len(calls) == 14:
            raise OSError("disk full")
        return real(a, b)

    monkeypatch.setattr(show_files.shutil, "move", flaky)
    with pytest.raises(OSError):
        show_reorder.reorder(db, show, [L(1, ids[::-1]), L(None, [])], [])
    monkeypatch.setattr(show_files.shutil, "move", real)
    assert len(calls) >= 14
    assert tree(show) == before_tree
    assert rows(db, show) == before_rows


def test_route_previews_applies_and_answers_409_during_a_sync(client, api):
    show_id, ids = api
    url = f"/api/shows/{show_id}/reorder"
    body = {"seasons": [{"season": 1, "video_ids": [ids["s1e3"], ids["s1e2"], ids["s1e1"]]}]}
    r = client.post(url, json={**body, "dry_run": True})
    assert r.json() == {"changed": 2, "created": [], "emptied": [], "removed": []}
    assert client.post(url, json=body).json()["changed"] == 2
    show_sync._active.add(show_id)
    try:
        assert client.post(url, json=body).status_code == 409
    finally:
        show_sync._active.discard(show_id)
    bad = {"seasons": [{"season": 1, "video_ids": [ids["s1e1"]]}]}
    assert client.post(url, json=bad).status_code == 409


def test_a_running_move_blocks_a_reorder_and_the_lock_is_released(env, client, api):
    db, show, _ = seeded(env, 2)
    ids = [vid(db, show, f"s1e{e}") for e in (1, 2)]
    show_health._running.add(show.id)
    try:
        with pytest.raises(MoveError, match="already running"):
            show_reorder.reorder(db, show, [L(1, ids[::-1])], [])
    finally:
        show_health._running.discard(show.id)
    show_reorder.reorder(db, show, [L(1, ids[::-1])], [])
    assert show.id not in show_health._running
    show_id, route_ids = api
    show_health._running.add(show_id)
    try:
        body = {"seasons": [{"season": 1, "video_ids": list(route_ids.values())}]}
        r = client.post(f"/api/shows/{show_id}/reorder", json=body)
        assert r.status_code == 409 and "already running" in r.json()["detail"]
    finally:
        show_health._running.discard(show_id)


def _fail(monkeypatch, db, name):
    """Makes db.<name> fail, but only once all four files of the test layout have been moved."""
    real, moved = getattr(db, name), []
    relocate = show_files.relocate

    def spy(*a, **k):
        moved.append(1)
        return relocate(*a, **k)

    def boom(*a, **k):
        if len(moved) < 4:
            return real(*a, **k)
        raise RuntimeError("db down")

    monkeypatch.setattr(show_files, "relocate", spy)
    monkeypatch.setattr(db, name, boom)


@pytest.mark.parametrize("step", ["flush", "commit"])
def test_a_database_failure_after_the_files_moved_puts_everything_back(env, monkeypatch, step):
    fs_db, show_id, tmp = env
    db = fs_db()
    show = db.get(Show, show_id)
    for s, n in ((1, 3), (2, 1)):
        for e in range(1, n + 1):
            seed(db, show, tmp, s, e)
    before_tree, before_rows = tree(show), rows(db, show)
    before_seasons = {r.season for r in db.query(ShowSeason).filter_by(show_id=show.id)}
    a, b, c, d = (vid(db, show, k) for k in ("s1e1", "s1e2", "s1e3", "s2e1"))
    layout = [L(1, [c, a]), L(2, []), L(None, [d, b])]
    _fail(monkeypatch, db, step)
    with pytest.raises(RuntimeError):
        show_reorder.reorder(db, show, layout, [2])
    monkeypatch.undo()
    db.rollback()
    assert tree(show) == before_tree
    assert rows(db, show) == before_rows
    assert {r.season for r in db.query(ShowSeason).filter_by(show_id=show.id)} == before_seasons
    dirs = {d for d, _, _ in os.walk(show.folder)}
    assert dirs == {show.folder, *(os.path.join(show.folder, f"Season 0{n}") for n in (1, 2))}
    assert not os.path.exists(os.path.join(show.folder, "Season 03"))
