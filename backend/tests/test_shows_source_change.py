import pytest
from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import show_listing, show_sync

CHANNEL = "https://www.youtube.com/@alpha"


@pytest.fixture(autouse=True)
def _clean(engine):
    def wipe():
        with Session(engine) as s:
            for model in (ShowVideo, ShowSeason, ShowSource, Show):
                s.query(model).delete()
            s.commit()

    wipe()
    show_sync._active.clear()
    yield
    wipe()
    show_sync._active.clear()


@pytest.fixture
def world(engine, tmp_path):
    ids: dict[str, int] = {}
    with Session(engine) as s:
        show = Show(name="Alpha", folder=str(tmp_path / "Alpha"))
        show.sources = [
            ShowSource(url=CHANNEL, kind="channel", title="Alpha", position=0),
            ShowSource(url="https://www.youtube.com/playlist?list=p", kind="playlist", position=1),
        ]
        s.add(show)
        s.flush()
        a, b = show.sources[0].id, show.sources[1].id

        def add(name, section, state, source=a):
            v = ShowVideo(
                show_id=show.id,
                source_id=source,
                video_id=name,
                title=name,
                section=section,
                state=state,
            )
            s.add(v)
            s.flush()
            ids[name] = v.id

        add("v1", "videos", ShowVideoState.FILED)
        add("s1", "shorts", ShowVideoState.FILED)
        add("s2", "shorts", ShowVideoState.MISSING)
        add("s3", "shorts", ShowVideoState.HELD)
        add("s4", "shorts", ShowVideoState.REJECTED)
        add("l1", "live", ShowVideoState.FILED)
        add("sf", "shorts", ShowVideoState.FAILED)
        add("so", "shorts", ShowVideoState.FILED, source=b)
        s.commit()
        return {"show": show.id, "a": a, "b": b, "ids": ids}


def _entry(video_id, section):
    return show_listing.Entry(video_id, video_id, "u", 1, None, None, None, section)


@pytest.fixture
def listing(monkeypatch):
    calls: list[tuple[str, str]] = []
    result: dict = {"shorts": [], "live": []}

    def fake(url, section):
        calls.append((url, section))
        found = result[section]
        if isinstance(found, Exception):
            raise found
        return found

    monkeypatch.setattr(show_listing, "list_section", fake)
    return type("L", (), {"calls": calls, "result": result})


def _preview(client, w, key="a", **params):
    return client.get(f"/api/shows/{w['show']}/sources/{w[key]}/change-preview", params=params)


def test_turning_shorts_on_counts_listed_videos_not_yet_recorded(client, world, listing):
    listing.result["shorts"] = [
        _entry("s1", "shorts"),
        _entry("n1", "shorts"),
        _entry("n2", "shorts"),
    ]
    body = _preview(client, world, include_shorts=True).json()
    assert body["live"] is None
    assert body["shorts"] == {
        "direction": "on",
        "supported": True,
        "count": 2,
        "held": 0,
        "episode_ids": [],
    }
    assert listing.calls == [(CHANNEL, "shorts")]


def test_a_failed_video_is_fetched_again_so_it_counts(client, world, listing):
    listing.result["shorts"] = [_entry("sf", "shorts")]
    assert _preview(client, world, include_shorts=True).json()["shorts"]["count"] == 1


def test_turning_live_on_lists_the_live_tab_only(client, world, listing):
    listing.result["live"] = [_entry("x", "live")]
    body = _preview(client, world, include_live=True).json()
    assert body["shorts"] is None
    assert body["live"]["count"] == 1
    assert listing.calls == [(CHANNEL, "live")]


def test_the_first_sync_choice_still_applies_to_a_source_never_synced(
    client, world, listing, engine
):
    with Session(engine) as s:
        src = s.get(ShowSource, world["a"])
        src.first_sync_mode, src.first_sync_value = "latest", "1"
        s.commit()
    listing.result["shorts"] = [_entry("n1", "shorts"), _entry("n2", "shorts")]
    assert _preview(client, world, include_shorts=True).json()["shorts"]["count"] == 1


def test_a_listing_failure_says_the_count_is_unavailable(client, world, listing):
    listing.result["shorts"] = show_listing.ListingError("The site took too long.")
    res = _preview(client, world, include_shorts=True)
    assert res.status_code == 200
    assert res.json()["shorts"]["count"] is None


def test_a_playlist_has_no_sections_and_is_not_listed(client, world, listing):
    body = _preview(client, world, key="b", include_shorts=True).json()
    assert body["shorts"]["supported"] is False
    assert body["shorts"]["count"] == 0
    assert listing.calls == []


def test_turning_shorts_off_counts_what_is_in_the_show(client, world, listing, engine):
    with Session(engine) as s:
        s.get(ShowSource, world["a"]).include_shorts = True
        s.commit()
    body = _preview(client, world, include_shorts=False).json()
    ids = world["ids"]
    assert body["shorts"]["direction"] == "off"
    assert body["shorts"]["count"] == 2
    assert body["shorts"]["held"] == 1
    assert sorted(body["shorts"]["episode_ids"]) == sorted([ids["s1"], ids["s2"]])
    assert listing.calls == []


def test_a_value_equal_to_the_current_one_is_no_change(client, world, listing):
    body = _preview(client, world, include_shorts=False, include_live=False).json()
    assert body == {"shorts": None, "live": None}
    assert listing.calls == []


def test_nothing_given_is_no_change(client, world, listing):
    assert _preview(client, world).json() == {"shorts": None, "live": None}


def test_both_sections_can_be_asked_at_once(client, world, listing, engine):
    with Session(engine) as s:
        s.get(ShowSource, world["a"]).include_live = True
        s.commit()
    listing.result["shorts"] = [_entry("n1", "shorts")]
    body = _preview(client, world, include_shorts=True, include_live=False).json()
    assert body["shorts"]["count"] == 1
    assert body["live"]["direction"] == "off"
    assert body["live"]["count"] == 1


def test_unknown_show_or_source_is_404(client, world, listing):
    assert client.get("/api/shows/9999/sources/1/change-preview").status_code == 404
    res = client.get(f"/api/shows/{world['show']}/sources/9999/change-preview")
    assert res.status_code == 404


def test_a_source_of_another_show_is_404(client, world, listing, engine):
    with Session(engine) as s:
        other = Show(name="Beta", folder="/tmp/beta")
        other.sources = [ShowSource(url="x", kind="channel", position=0)]
        s.add(other)
        s.commit()
        other_source = other.sources[0].id
    res = client.get(f"/api/shows/{world['show']}/sources/{other_source}/change-preview")
    assert res.status_code == 404


def test_the_preview_changes_nothing(client, world, listing, engine):
    listing.result["shorts"] = [_entry("n1", "shorts")]

    def snapshot():
        with Session(engine) as s:
            sources = [
                (x.id, x.include_shorts, x.include_live, x.first_synced_at)
                for x in s.query(ShowSource).order_by(ShowSource.id)
            ]
            videos = [
                (v.id, v.state, v.season, v.episode)
                for v in s.query(ShowVideo).order_by(ShowVideo.id)
            ]
            return sources, videos, s.query(ShowSeason).count()

    before = snapshot()
    _preview(client, world, include_shorts=True, include_live=True)
    _preview(client, world, include_shorts=False)
    assert snapshot() == before


def test_the_listing_runs_without_a_database_session_open(client, world, engine, monkeypatch):
    checked_out: list[int] = []

    def fake(url, section):
        checked_out.append(engine.pool.checkedout())
        return []

    monkeypatch.setattr(show_listing, "list_section", fake)
    assert _preview(client, world, include_shorts=True).status_code == 200
    assert checked_out == [0]


def test_list_section_reads_the_one_tab(monkeypatch):
    seen = []

    def fake(url, section, *, required):
        seen.append((url, section, required))
        return []

    monkeypatch.setattr(show_listing, "_entries", fake)
    show_listing.list_section(CHANNEL, "shorts")
    show_listing.list_section(CHANNEL + "/videos", "live")
    assert seen == [(CHANNEL + "/shorts", "shorts", True), (CHANNEL + "/streams", "live", True)]


def test_list_section_is_empty_for_a_playlist_or_another_site(monkeypatch):
    def boom(*_a, **_k):
        raise AssertionError("must not list")

    monkeypatch.setattr(show_listing, "_entries", boom)
    assert show_listing.list_section("https://www.youtube.com/playlist?list=p", "shorts") == []
    assert show_listing.list_section("https://example.com/c/alpha", "live") == []


def test_patch_still_changes_the_flags_and_nothing_else(client, world, engine):
    url = f"/api/shows/{world['show']}/sources/{world['a']}"
    res = client.patch(url, json={"include_shorts": True, "hold_for_review": True})
    assert res.status_code == 200
    with Session(engine) as s:
        src = s.get(ShowSource, world["a"])
        assert (src.include_shorts, src.hold_for_review, src.include_live) == (True, True, False)
        assert s.query(ShowVideo).count() == 8


def test_a_source_can_go_back_to_a_fixed_season_it_already_owns(client, world, engine):
    with Session(engine) as s:
        src = s.get(ShowSource, world["a"])
        src.season_rule, src.season_number = "fixed", 3
        s.add(ShowSeason(show_id=world["show"], season=3, key=f"source:{world['a']}", title="x"))
        s.commit()
    url = f"/api/shows/{world['show']}/sources/{world['a']}"
    assert client.patch(url, json={"season_rule": "uploader"}).status_code == 200
    assert client.patch(url, json={"season_rule": "fixed"}).status_code == 200
    assert client.patch(url, json={"season_number": 9}).status_code == 409


def test_the_show_says_which_sources_own_their_season(client, world, engine):
    with Session(engine) as s:
        s.add(ShowSeason(show_id=world["show"], season=3, key=f"source:{world['a']}", title="x"))
        s.commit()
    sources = client.get(f"/api/shows/{world['show']}").json()["sources"]
    assert {x["id"]: x["season_locked"] for x in sources} == {
        world["a"]: True,
        world["b"]: False,
    }
    listed = client.get("/api/shows").json()[0]["sources"]
    assert all(x["season_locked"] is False for x in listed)
