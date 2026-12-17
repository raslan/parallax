import pytest

from app.models.show import Show, ShowSource, ShowVideo, ShowVideoState
from app.services import show_records, show_seasons


@pytest.fixture
def setup(db, tmp_path):
    show = Show(name="Alpha", folder=str(tmp_path))
    show.sources.append(
        ShowSource(url="u", kind="channel", title="Chan", season_rule="cuts", season_number=1)
    )
    db.add(show)
    db.flush()
    source = show.sources[0]
    videos = {
        n: ShowVideo(
            show_id=show.id,
            source_id=source.id,
            video_id=f"v{n}",
            title=f"Title {n}",
            upload_date=f"2025-03-{n:02d}",
            state=ShowVideoState.DOWNLOADING,
        )
        for n in range(1, 9)
    }
    db.add_all(videos.values())
    db.flush()
    return show, source, videos


def test_first_videos_take_the_sources_season(db, setup):
    show, _, videos = setup
    first = [videos[n] for n in range(1, 4)]
    show_records.assign(db, show, first)
    assert {v.season for v in first} == {1}


def test_new_videos_follow_where_the_user_moved_the_older_ones(db, setup):
    show, _, videos = setup
    for n, season in ((1, 1), (2, 1), (3, 2), (4, 2)):
        videos[n].season, videos[n].episode = season, n
    db.flush()
    later = [videos[n] for n in range(5, 7)]
    show_records.assign(db, show, later)
    assert {v.season for v in later} == {2}


def test_a_video_older_than_all_joins_the_oldest_ones_season(db, setup):
    show, source, videos = setup
    for n, season in ((3, 2), (4, 3)):
        videos[n].season, videos[n].episode = season, 1
    db.flush()
    assert show_seasons.season_for(db, show, source, videos[1], "videos") == 2
    assert show_seasons.season_for(db, show, source, videos[8], "videos") == 3
