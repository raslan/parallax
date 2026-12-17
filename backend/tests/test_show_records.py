import pytest

from app.models.show import Show, ShowSource, ShowVideo, ShowVideoState
from app.services import show_records
from app.services.show_listing import Entry


def entry(vid, index=1, section="videos", uploader="Up"):
    return Entry(vid, f"T {vid}", f"https://x.example/{vid}", index, 60.0, None, uploader, section)


def source(pos, *, mode="all", value=None, synced=False, kind="playlist", sid=None):
    from datetime import datetime

    return ShowSource(
        id=sid or pos + 1,
        position=pos,
        url=f"https://x.example/s{pos}",
        kind=kind,
        first_sync_mode=mode,
        first_sync_value=value,
        first_synced_at=datetime(2025, 1, 1) if synced else None,
    )


def ids(planned):
    return [p.entry.video_id for p in planned]


def test_known_ids_are_never_planned():
    s = source(0)
    got = show_records.plan_new([s], {1: [entry("a"), entry("b")]}, {"a"}, True)
    assert ids(got) == ["b"]


def test_failed_ids_are_planned_again():
    s = source(0, synced=True)
    got = show_records.plan_new([s], {1: [entry("a"), entry("b")]}, {"b"}, True)
    assert ids(got) == ["a"]


def test_lowest_position_source_wins_a_shared_video():
    first, second = source(0), source(1)
    got = show_records.plan_new(
        [second, first], {1: [entry("a"), entry("b")], 2: [entry("b"), entry("c")]}, set(), True
    )
    assert [(p.entry.video_id, p.source_id) for p in got] == [("a", 1), ("b", 1), ("c", 2)]


def test_first_sync_latest_n_skips_older_as_skipped_records():
    s = source(0, mode="latest", value="2", kind="channel")
    listing = {1: [entry("new"), entry("mid"), entry("old")]}
    assert ids(show_records.plan_new([s], listing, set(), True)) == ["new", "mid"]
    assert ids(show_records.plan_skipped([s], listing, set(), True)) == ["old"]


def test_first_sync_from_video_includes_it_and_newer():
    s = source(0, mode="from_video", value="mid", kind="channel")
    listing = {1: [entry("new"), entry("mid"), entry("old")]}
    assert ids(show_records.plan_new([s], listing, set(), True)) == ["new", "mid"]
    assert ids(show_records.plan_skipped([s], listing, set(), True)) == ["old"]


def test_playlist_latest_means_the_end_of_the_list():
    s = source(0, mode="latest", value="1", kind="playlist")
    listing = {1: [entry("a"), entry("b")]}
    assert ids(show_records.plan_new([s], listing, set(), True)) == ["b"]


def test_later_sync_ignores_first_sync_mode():
    s = source(0, mode="latest", value="1", synced=True)
    listing = {1: [entry("a"), entry("b"), entry("c")]}
    assert ids(show_records.plan_new([s], listing, set(), True)) == ["a", "b", "c"]
    assert show_records.plan_skipped([s], listing, set(), True) == []


@pytest.fixture
def show(db, tmp_path):
    s = Show(name="Alpha", folder=str(tmp_path))
    s.sources.append(
        ShowSource(url="u", kind="playlist", title="P", season_rule="fixed", season_number=1)
    )
    db.add(s)
    db.flush()
    return s


def video(db, show, vid, *, season=None, episode=None, state=ShowVideoState.DOWNLOADING, date=None):
    v = ShowVideo(
        show_id=show.id,
        source_id=show.sources[0].id,
        video_id=vid,
        title=vid,
        upload_date=date,
        season=season,
        episode=episode,
        state=state,
    )
    db.add(v)
    db.flush()
    return v


def test_next_episode_counts_deleted(db, show):
    video(db, show, "a", season=1, episode=1, state=ShowVideoState.FILED)
    video(db, show, "b", season=1, episode=2, state=ShowVideoState.DELETED)
    assert show_records.next_episode(db, show.id, 1) == 3
    assert show_records.next_episode(db, show.id, 2) == 1


def test_late_older_video_gets_next_free_number(db, show):
    video(db, show, "a", season=1, episode=1, state=ShowVideoState.FILED, date="2025-05-01")
    late = video(db, show, "z", date="2020-01-01")
    show_records.assign(db, show, [late])
    assert (late.season, late.episode) == (1, 2)


def test_upload_date_order_puts_undated_last(db, show):
    show.episode_order = "upload_date"
    undated = video(db, show, "u")
    newer = video(db, show, "n", date="2025-02-01")
    older = video(db, show, "o", date="2024-02-01")
    show_records.assign(db, show, [undated, newer, older])
    assert [v.episode for v in (older, newer, undated)] == [1, 2, 3]


def test_playlist_order_follows_the_batch(db, show):
    a, b = video(db, show, "a", date="2025-02-01"), video(db, show, "b", date="2024-02-01")
    show_records.assign(db, show, [a, b])
    assert (a.episode, b.episode) == (1, 2)


def test_channel_first_sync_numbers_oldest_first_then_continues(db, show):
    show.sources[0].kind = "channel"
    newest, middle, oldest = (video(db, show, n) for n in ("n", "m", "o"))
    show_records.assign(db, show, [newest, middle, oldest])
    assert [v.episode for v in (oldest, middle, newest)] == [1, 2, 3]
    later = video(db, show, "later")
    show_records.assign(db, show, [later])
    assert later.episode == 4


def test_playlist_batches_keep_listing_order_beside_a_channel(db, show):
    show.sources[0].kind = "channel"
    playlist = ShowSource(url="p", kind="playlist", title="P", position=1, season_number=2)
    show.sources.append(playlist)
    db.flush()
    c1, c2 = video(db, show, "c1"), video(db, show, "c2")
    p1 = video(db, show, "p1")
    p2 = video(db, show, "p2")
    p1.source_id = p2.source_id = playlist.id
    show_records.assign(db, show, [c1, c2, p1, p2])
    assert (c2.episode, c1.episode) == (1, 2)
    assert (p1.episode, p2.episode) == (1, 2)


def test_assign_keeps_numbers_already_given(db, show):
    done = video(db, show, "d", season=1, episode=1)
    new = video(db, show, "n")
    show_records.assign(db, show, [done, new])
    assert (done.episode, new.episode) == (1, 2)


def test_next_episode_takes_the_lowest_free_number(db, show):
    video(db, show, "a", season=1, episode=1, state=ShowVideoState.FILED)
    video(db, show, "c", season=1, episode=3, state=ShowVideoState.FILED)
    video(db, show, "d", season=1, episode=4, state=ShowVideoState.DELETED)
    assert show_records.next_episode(db, show.id, 1) == 2


def test_a_batch_fills_gaps_in_order_then_continues(db, show):
    video(db, show, "a", season=1, episode=1, state=ShowVideoState.FILED)
    video(db, show, "d", season=1, episode=4, state=ShowVideoState.FILED)
    batch = [video(db, show, n) for n in ("x", "y", "z")]
    show_records.assign(db, show, batch)
    assert [v.episode for v in batch] == [2, 3, 5]


def test_forgetting_a_middle_episode_frees_its_number(db, show):
    middle = video(db, show, "b", season=1, episode=2, state=ShowVideoState.MISSING)
    video(db, show, "a", season=1, episode=1, state=ShowVideoState.FILED)
    video(db, show, "c", season=1, episode=3, state=ShowVideoState.FILED)
    db.delete(middle)
    db.flush()
    new = video(db, show, "n")
    show_records.assign(db, show, [new])
    assert new.episode == 2
