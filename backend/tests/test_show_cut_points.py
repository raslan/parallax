import json

import pytest
from sqlalchemy.orm import Session

from app.models.settings import Setting
from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import show_listing, show_records, show_seasons


@pytest.fixture(autouse=True)
def _clean_shows(engine):
    def wipe():
        with Session(engine) as s:
            s.query(ShowVideo).delete()
            s.query(ShowSource).delete()
            s.query(Show).delete()
            s.query(Setting).filter(Setting.key == "shows_base_dir").delete()
            s.commit()

    wipe()
    yield
    wipe()


def _day(n):
    return f"2025-03-{n:02d}"


def _video(show_id, source_id, n, state=ShowVideoState.DOWNLOADING):
    return ShowVideo(
        show_id=show_id,
        source_id=source_id,
        video_id=f"v{n}",
        title=f"Title {n}",
        uploader="Up",
        upload_date=_day(n),
        state=state,
    )


@pytest.fixture
def setup(db, tmp_path):
    show = Show(name="Alpha", folder=str(tmp_path))
    show.sources.append(
        ShowSource(url="u", kind="channel", title="Chan", season_rule="cuts", season_number=1)
    )
    db.add(show)
    db.flush()
    source = show.sources[0]
    videos = {n: _video(show.id, source.id, n) for n in range(1, 9)}
    db.add_all(videos.values())
    db.flush()
    return show, source, videos


def test_cut_points_split_seasons_newest_first(db, setup):
    show, source, videos = setup
    source.cut_points = json.dumps(["v3", "v6"])
    got = {
        n: show_seasons.season_for(db, show, source, v, "videos")
        for n, v in sorted(videos.items(), reverse=True)
    }
    assert got == {1: 1, 2: 1, 3: 2, 4: 2, 5: 2, 6: 3, 7: 3, 8: 3}


def test_adding_cut_point_does_not_renumber_filed_videos(db, setup):
    show, source, videos = setup
    first = [videos[n] for n in range(1, 5)]
    show_records.assign(db, show, first)
    assert {v.season for v in first} == {1}
    source.cut_points = json.dumps(["v3"])
    later = [videos[n] for n in range(5, 9)]
    show_records.assign(db, show, later)
    assert {v.season for v in first} == {1}
    assert {v.season for v in later} == {2}


def test_a_cut_naming_another_sources_video_is_ignored(db, setup):
    show, source, videos = setup
    other = ShowSource(url="o", kind="playlist", title="Other", position=1, season_number=2)
    show.sources.append(other)
    db.flush()
    videos[3].source_id = other.id
    source.cut_points = json.dumps(["v3"])
    got = {show_seasons.season_for(db, show, source, v, "videos") for v in videos.values()}
    assert got == {1}


def test_cut_season_keys_follow_the_source(db, setup):
    show, source, videos = setup
    source.cut_points = json.dumps(["v5"])
    show_seasons.season_for(db, show, source, videos[7], "videos")
    keys = {s.key for s in db.query(ShowSeason).filter_by(show_id=show.id)}
    assert f"cut:{source.id}:1" in keys


@pytest.fixture
def api(client, monkeypatch):
    monkeypatch.setattr(
        show_listing,
        "probe_url",
        lambda url, **_: show_listing.Probe("channel", url, "Chan", [], "YoutubeTab", True),
    )
    show = client.post("/api/shows", json={"name": "Alpha"}).json()
    src = client.post(
        f"/api/shows/{show['id']}/sources",
        json={"url": "https://x.example/c", "season_rule": "cuts"},
    ).json()
    return show, src


def _seed_video(engine, show, src, n):
    with Session(engine) as s:
        s.add(_video(show["id"], src["id"], n, ShowVideoState.FILED))
        s.commit()


def _cut(client, show, src, video_id, add=True):
    return client.post(
        f"/api/shows/{show['id']}/sources/{src['id']}/cut-points",
        json={"video_id": video_id, "add": add},
    )


def test_cut_point_route_adds_and_removes(client, engine, api):
    show, src = api
    _seed_video(engine, show, src, 4)
    assert _cut(client, show, src, "v4").json()["cut_points"] == ["v4"]
    assert _cut(client, show, src, "v4").json()["cut_points"] == ["v4"]
    assert _cut(client, show, src, "v4", add=False).json()["cut_points"] == []


def test_cut_point_route_refuses_other_rules_and_unknown_videos(client, engine, api):
    show, src = api
    assert _cut(client, show, src, "nope").status_code == 404
    other = client.post(
        f"/api/shows/{show['id']}/sources",
        json={"url": "https://x.example/d", "season_rule": "uploader"},
    ).json()
    _seed_video(engine, show, other, 5)
    assert _cut(client, show, other, "v5").status_code == 400
