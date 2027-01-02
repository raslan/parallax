"""A deleted episode keeps its record but not its number, so two records can share one."""

import os

import pytest

from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import (
    artwork,
    show_files,
    show_health,
    show_move,
    show_records,
    show_renumber,
    show_reorder,
    show_review,
)

S = ShowVideoState


@pytest.fixture
def db(fs_db, monkeypatch):
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])
    with fs_db() as session:
        yield session


@pytest.fixture
def show(db, tmp_path):
    folder = tmp_path / "Alpha"
    folder.mkdir()
    s = Show(name="Alpha", folder=str(folder))
    s.sources.append(ShowSource(url="u", kind="playlist", title="P", season_number=1))
    db.add(s)
    db.flush()
    db.add(ShowSeason(show_id=s.id, season=1, key=f"source:{s.sources[0].id}"))
    db.commit()
    return s


@pytest.fixture
def add(db, show, tmp_path):
    def make(vid, episode, state=S.FILED, season=1):
        v = ShowVideo(
            show_id=show.id,
            source_id=show.sources[0].id,
            video_id=vid,
            title=vid,
            season=season,
            episode=episode,
            state=state,
        )
        db.add(v)
        db.flush()
        if state in (S.FILED, S.HELD):
            folder = tmp_path / "stage"
            if state == S.HELD:
                folder = tmp_path / "Alpha" / ".pending" / "sync-x"
            folder.mkdir(parents=True, exist_ok=True)
            src = folder / f"{vid}.mp4"
            src.write_bytes(b"clip")
            v.path = str(src)
            if state == S.FILED:
                v.path = None
                show_files.file_video(db, show, v, str(src))
        db.commit()
        return v

    return make


def numbers(db, show):
    return {
        v.video_id: (v.season, v.episode) for v in db.query(ShowVideo).filter_by(show_id=show.id)
    }


def test_a_new_video_takes_a_deleted_episodes_number(db, show, add):
    add("a", 1)
    gone = add("b", 2)
    add("c", 3)
    show_health.delete_video(db, show, gone)
    new = add("new", None, S.DOWNLOADING)
    show_records.assign(db, show, [new])
    assert new.episode == 2
    assert numbers(db, show)["b"] == (1, 2) and gone.state == S.DELETED


def test_a_missing_episode_keeps_its_number(db, show, add):
    add("a", 1)
    add("b", 2, S.MISSING)
    assert show_records.next_episode(db, show.id, 1) == 3


def test_download_again_takes_the_next_free_number_when_its_own_is_taken(db, show, add):
    add("a", 1)
    gone = add("b", 2, S.DELETED)
    add("new", 2)
    add("c", 4)
    show_health.redownload(db, show, gone)
    assert (gone.state, gone.episode) == (S.FAILED, 3)
    assert "episode 3" in gone.last_error


def test_download_again_keeps_a_number_that_is_still_free(db, show, add):
    add("a", 1)
    gone = add("b", 3, S.DELETED)
    show_health.redownload(db, show, gone)
    assert gone.episode == 3


def test_two_deleted_episodes_with_one_number_come_back_apart(db, show, add):
    first, second = add("a", 1, S.DELETED), add("b", 1, S.DELETED)
    done, skipped = show_health.bulk(db, show, [first.id, second.id], show_health.redownload)
    assert (done, skipped) == ([first.id, second.id], [])
    assert (first.episode, second.episode) == (1, 2)


def test_a_held_video_can_take_a_deleted_episodes_number(db, show, add):
    add("gone", 2, S.DELETED)
    held = add("h", 2, S.HELD)
    show_review.approve(db, show, held, season=None, episode=None)
    assert (held.state, held.episode) == (S.FILED, 2)


def test_moving_to_a_season_goes_after_its_last_episode_not_a_deleted_one(db, show, add):
    pick = add("a", 1)
    db.add(ShowSeason(show_id=show.id, season=2, key="k2"))
    add("x", 1, season=2)
    add("gone", 7, S.DELETED, season=2)
    show_move.move_videos(db, show, [pick.id], 2)
    assert (pick.season, pick.episode) == (2, 2)


def test_a_move_closes_the_gap_once_when_a_deleted_record_shares_the_number(db, show, add):
    add("a", 1)
    add("gone", 2, S.DELETED)
    pick = add("b", 2)
    after = add("c", 3)
    show_move.move_videos(db, show, [pick.id], None)
    assert after.episode == 2
    assert os.path.isfile(after.path)


def test_a_cut_leaves_no_gap_for_deleted_records(db, show, add):
    add("a", 1)
    cut = add("b", 2)
    gone = add("gone", 3, S.DELETED)
    last = add("c", 3)
    show_move.cut_here(db, show, cut.id)
    assert (cut.season, cut.episode) == (2, 1)
    assert (last.season, last.episode) == (2, 2)
    assert gone.season == 2


def test_a_reorder_uses_the_numbers_of_deleted_records(db, show, add):
    a = add("a", 1)
    add("gone", 2, S.DELETED)
    b = add("b", 3)
    layout = [show_reorder.SeasonLayout(1, [b.id, a.id])]
    show_reorder.reorder(db, show, layout, [])
    assert (b.episode, a.episode) == (1, 2)


def test_renumbering_a_season_keeps_records_that_share_a_number(db, show, add):
    live = add("a", 1)
    gone = add("gone", 1, S.DELETED)
    show_renumber.renumber(db, show, show.sources[0], 5)
    assert (live.season, live.episode) == (gone.season, gone.episode) == (5, 1)
    assert os.path.isfile(live.path)
