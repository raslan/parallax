import pytest

from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import show_seasons


@pytest.fixture
def show(db, tmp_path):
    s = Show(name="Alpha", folder=str(tmp_path))
    db.add(s)
    db.flush()
    return s


def add_source(db, show, rule, number=1):
    src = ShowSource(
        url=f"u{len(show.sources)}",
        kind="playlist",
        title="Playlist One",
        position=len(show.sources),
        season_rule=rule,
        season_number=number,
    )
    show.sources.append(src)
    db.flush()
    return src


def vid(db, show, src, video_id, uploader="Up", date="2025-03-04"):
    v = ShowVideo(
        show_id=show.id,
        source_id=src.id,
        video_id=video_id,
        title=video_id,
        uploader=uploader,
        upload_date=date,
        state=ShowVideoState.DOWNLOADING,
    )
    db.add(v)
    db.flush()
    return v


def season(db, show, src, v, section="videos"):
    return show_seasons.season_for(db, show, src, v, section)


def test_uploader_rule_numbers_seasons_by_first_appearance(db, show):
    src = add_source(db, show, "uploader")
    got = [season(db, show, src, vid(db, show, src, f"v{i}", up)) for i, up in enumerate("BAB")]
    assert got == [1, 2, 1]


def test_same_uploader_across_two_sources_shares_a_season(db, show):
    a, b = add_source(db, show, "uploader"), add_source(db, show, "uploader")
    one = season(db, show, a, vid(db, show, a, "x", "Same"))
    two = season(db, show, b, vid(db, show, b, "y", "Same"))
    assert one == two


def test_new_uploader_never_changes_existing_season_numbers(db, show):
    src = add_source(db, show, "uploader")
    first = season(db, show, src, vid(db, show, src, "a", "A"))
    season(db, show, src, vid(db, show, src, "b", "B"))
    assert season(db, show, src, vid(db, show, src, "c", "A")) == first


def test_year_rule_uses_the_year_as_season_number(db, show):
    src = add_source(db, show, "year")
    assert season(db, show, src, vid(db, show, src, "a", date="2024-06-01")) == 2024
    row = db.query(ShowSeason).filter_by(show_id=show.id, key="year:2024").one()
    assert row.title == "2024"


def test_undated_video_under_year_rule_goes_to_unknown_year_season(db, show):
    src = add_source(db, show, "year")
    n = season(db, show, src, vid(db, show, src, "a", date=None))
    row = db.query(ShowSeason).filter_by(show_id=show.id, key="year:unknown").one()
    assert (row.season, row.title) == (n, "Unknown year")
    assert n < 1000


def test_shorts_and_live_get_their_own_seasons_whatever_the_rule(db, show):
    src = add_source(db, show, "year")
    s = season(db, show, src, vid(db, show, src, "a"), "shorts")
    live = season(db, show, src, vid(db, show, src, "b"), "live")
    titles = {r.key: r.title for r in db.query(ShowSeason).filter_by(show_id=show.id)}
    assert titles == {"section:shorts": "Shorts", "section:live": "Live streams"}
    assert s != live


def test_allocator_skips_numbers_used_by_fixed_sources(db, show):
    add_source(db, show, "fixed", 3)
    src = add_source(db, show, "uploader")
    assert season(db, show, src, vid(db, show, src, "a", "A")) == 4


def test_allocator_never_collides_with_year_seasons(db, show):
    year = add_source(db, show, "year")
    season(db, show, year, vid(db, show, year, "a", date="2024-01-01"))
    up = add_source(db, show, "uploader")
    assert season(db, show, up, vid(db, show, up, "b", "A")) == 1
    assert show_seasons.next_free(db, show) == 2


def test_missing_uploader_falls_back_to_unknown(db, show):
    src = add_source(db, show, "uploader")
    season(db, show, src, vid(db, show, src, "a", uploader=None))
    row = db.query(ShowSeason).filter_by(show_id=show.id, key="uploader:Unknown").one()
    assert row.title == "Unknown"


def test_fixed_rule_uses_the_source_number_and_title(db, show):
    src = add_source(db, show, "fixed", 7)
    assert season(db, show, src, vid(db, show, src, "a")) == 7
    row = db.query(ShowSeason).filter_by(show_id=show.id, key=f"source:{src.id}").one()
    assert row.title == "Playlist One"
