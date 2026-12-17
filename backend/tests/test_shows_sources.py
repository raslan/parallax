import pytest
from sqlalchemy.orm import Session

from app.models.settings import Setting
from app.services import show_listing


@pytest.fixture(autouse=True)
def _clean_shows(engine):
    from app.models.show import Show, ShowSeason, ShowSource, ShowVideo

    def wipe():
        with Session(engine) as s:
            s.query(ShowVideo).delete()
            s.query(ShowSeason).delete()
            s.query(ShowSource).delete()
            s.query(Show).delete()
            s.query(Setting).filter(Setting.key == "shows_base_dir").delete()
            s.commit()

    wipe()
    yield
    wipe()


@pytest.fixture
def probe(monkeypatch):
    def fake(url, **_):
        if "bad" in url:
            raise show_listing.ListingError("That link is a single video.")
        if "watch?v=" in url:
            vid = url.split("watch?v=")[1]
            return show_listing.Probe("video", vid, f"Clip {vid}", [], "Youtube", False)
        kind = "playlist" if "list=" in url else "channel"
        return show_listing.Probe(kind, url, f"T {url[-3:]}", [], "YoutubeTab", True)

    monkeypatch.setattr(show_listing, "probe_url", fake)


@pytest.fixture
def show(client):
    return client.post("/api/shows", json={"name": "Alpha"}).json()


def _add(client, show, url, **body):
    return client.post(f"/api/shows/{show['id']}/sources", json={"url": url, **body})


def test_fixed_season_number_already_used_by_another_source_is_409(client, show, probe):
    assert _add(client, show, "https://y/playlist?list=a", season_number=2).status_code == 201
    r = _add(client, show, "https://y/playlist?list=b", season_number=2)
    assert r.status_code == 409
    assert len(client.get(f"/api/shows/{show['id']}").json()["sources"]) == 1


def test_add_playlist_source_assigns_next_position(client, show, probe):
    first = _add(client, show, "https://y/playlist?list=a", season_number=1).json()
    second = _add(client, show, "https://y/playlist?list=b", season_number=2).json()
    assert (first["position"], second["position"]) == (0, 1)
    assert second["kind"] == "playlist"
    assert second["season_rule"] == "fixed"
    assert second["first_sync_mode"] == "all"


def test_probe_failure_is_400_and_saves_nothing(client, show, probe):
    r = _add(client, show, "https://y/bad")
    assert r.status_code == 400
    assert "single video" in r.json()["detail"]
    assert client.get(f"/api/shows/{show['id']}").json()["sources"] == []


def test_picking_playlists_creates_one_source_each_with_given_seasons(client, show, probe):
    for n, season in (("a", 1), ("b", 2), ("c", 3)):
        assert _add(client, show, f"https://y/playlist?list={n}", season_number=season).is_success
    sources = client.get(f"/api/shows/{show['id']}").json()["sources"]
    got = [(s["kind"], s["season_number"]) for s in sources]
    assert got == [("playlist", i) for i in (1, 2, 3)]


def test_outside_videos_source_is_last(client, show, probe):
    _add(client, show, "https://y/playlist?list=a", season_number=1)
    _add(client, show, "https://y/playlist?list=b", season_number=2)
    _add(client, show, "https://y/@chan", season_number=3)
    sources = client.get(f"/api/shows/{show['id']}").json()["sources"]
    assert [s["kind"] for s in sources] == ["playlist", "playlist", "channel"]


def test_delete_source_keeps_other_positions_ordered(client, show, probe):
    ids = [
        _add(client, show, f"https://y/playlist?list={n}", season_number=i).json()["id"]
        for i, n in enumerate("abc", 1)
    ]
    assert client.delete(f"/api/shows/{show['id']}/sources/{ids[1]}").status_code == 204
    sources = client.get(f"/api/shows/{show['id']}").json()["sources"]
    assert [s["id"] for s in sources] == [ids[0], ids[2]]
    assert [s["position"] for s in sources] == [0, 1]
    assert client.delete(f"/api/shows/{show['id']}/sources/{ids[1]}").status_code == 404


def test_shorts_and_live_dropped_when_the_site_has_no_sections(client, show, monkeypatch):
    monkeypatch.setattr(
        show_listing,
        "probe_url",
        lambda url, **_: show_listing.Probe("channel", "c", "Other", [], "Vimeo", False),
    )
    r = _add(client, show, "https://o/c", include_shorts=True, include_live=True).json()
    assert (r["include_shorts"], r["include_live"]) == (False, False)


def test_patch_source_checks_season_conflict(client, show, probe):
    a = _add(client, show, "https://y/playlist?list=a", season_number=1).json()
    _add(client, show, "https://y/playlist?list=b", season_number=2)
    url = f"/api/shows/{show['id']}/sources/{a['id']}"
    assert client.patch(url, json={"season_number": 2}).status_code == 409
    assert client.patch(url, json={"hold_for_review": True}).json()["hold_for_review"] is True


def test_deleting_a_show_removes_its_sources(client, show, probe, engine):
    _add(client, show, "https://y/playlist?list=a", season_number=1)
    client.delete(f"/api/shows/{show['id']}")
    from app.models.show import ShowSource

    with Session(engine) as s:
        assert s.query(ShowSource).count() == 0


def test_season_conflict_and_missing_show_are_answered_before_any_lookup(client, show, monkeypatch):
    calls = []

    def fake(url, **_):
        calls.append(url)
        return show_listing.Probe("playlist", url, "T", [], "YoutubeTab", True)

    monkeypatch.setattr(show_listing, "probe_url", fake)
    assert _add(client, show, "https://y/playlist?list=a", season_number=1).status_code == 201
    assert _add(client, show, "https://y/playlist?list=b", season_number=1).status_code == 409
    assert client.post("/api/shows/99999/sources", json={"url": "https://y/x"}).status_code == 404
    assert calls == ["https://y/playlist?list=a"]


def test_videos_endpoint_returns_entries_and_maps_errors(client, monkeypatch):
    entry = show_listing.Entry(
        "v1", "A clip", "https://y/watch?v=v1", 1, 30.0, None, "Up", "shorts"
    )

    def fake(url, *, shorts, live):
        if "bad" in url:
            raise show_listing.ListingError("That link could not be read.")
        assert (shorts, live) == (True, False)
        return [entry]

    monkeypatch.setattr(show_listing, "list_entries", fake)
    ok = client.post("/api/shows/videos", json={"url": "https://y/@c", "shorts": True})
    assert ok.status_code == 200
    assert ok.json() == [
        {
            "video_id": "v1",
            "title": "A clip",
            "duration": 30.0,
            "thumbnail": None,
            "uploader": "Up",
            "section": "shorts",
        }
    ]
    bad = client.post("/api/shows/videos", json={"url": "https://y/bad", "shorts": True})
    assert bad.status_code == 400
    assert bad.json()["detail"] == "That link could not be read."


def test_probe_endpoint_maps_errors(client, probe):
    ok = client.post("/api/shows/probe", json={"url": "https://y/@chan"})
    assert ok.status_code == 200
    assert ok.json()["kind"] == "channel"
    assert client.post("/api/shows/probe", json={"url": "https://y/bad"}).status_code == 400


def test_first_sync_latest_needs_a_number(client, show, probe):
    r = _add(client, show, "https://y/@chan", first_sync_mode="latest", first_sync_value="x")
    assert r.status_code == 422


def test_duplicate_source_url_on_the_same_show_is_409(client, show, probe):
    assert _add(client, show, "https://Y.example/playlist?list=a").status_code == 201
    for same in ("https://y.example/playlist?list=a", " https://y.example/playlist/?list=a "):
        r = _add(client, show, same, season_number=2)
        assert r.status_code == 409 and "already" in r.json()["detail"]
    other = client.post("/api/shows", json={"name": "Beta"}).json()
    assert _add(client, other, "https://y.example/playlist?list=a").status_code == 201


def test_season_number_used_by_a_cuts_source_or_a_video_is_409(client, show, probe, engine):
    from app.models.show import ShowVideo

    r = _add(client, show, "https://y/playlist?list=a", season_rule="cuts", season_number=3)
    assert r.status_code == 201
    assert _add(client, show, "https://y/playlist?list=b", season_number=3).status_code == 409
    with Session(engine) as s:
        s.add(ShowVideo(show_id=show["id"], video_id="v", title="v", season=4, episode=1))
        s.commit()
    assert _add(client, show, "https://y/playlist?list=c", season_number=4).status_code == 409
    assert _add(client, show, "https://y/playlist?list=d", season_number=5).status_code == 201


def test_season_number_cannot_change_once_the_season_exists(client, show, probe, engine):
    from app.models.show import ShowSeason

    a = _add(client, show, "https://y/playlist?list=a", season_number=1).json()
    url = f"/api/shows/{show['id']}/sources/{a['id']}"
    assert client.patch(url, json={"season_number": 6}).json()["season_number"] == 6
    with Session(engine) as s:
        s.add(ShowSeason(show_id=show["id"], season=6, key=f"source:{a['id']}", title="x"))
        s.commit()
    assert client.patch(url, json={"season_number": 7}).status_code == 409
    assert client.patch(url, json={"season_number": 6}).status_code == 200


def _bulk(client, show, *items):
    return client.post(f"/api/shows/{show['id']}/sources/bulk", json={"sources": list(items)})


def _item(url, **body):
    return {"url": url, **body}


def _sources(client, show):
    return client.get(f"/api/shows/{show['id']}").json()["sources"]


def test_bulk_adds_every_source_in_order(client, show, probe):
    r = _bulk(
        client,
        show,
        _item("https://y/playlist?list=a", season_number=1),
        _item("https://y/playlist?list=b", season_number=2),
    )
    assert r.status_code == 201
    assert [(s["position"], s["season_number"]) for s in r.json()] == [(0, 1), (1, 2)]
    assert len(_sources(client, show)) == 2


def test_bulk_season_clash_with_the_show_adds_nothing(client, show, probe):
    _add(client, show, "https://y/playlist?list=a", season_number=1)
    r = _bulk(
        client,
        show,
        _item("https://y/playlist?list=b", season_number=2),
        _item("https://y/playlist?list=c", season_number=1),
    )
    assert r.status_code == 422
    assert [e["loc"] for e in r.json()["detail"]] == [["body", "sources", 1]]
    assert len(_sources(client, show)) == 1


def test_bulk_season_clash_within_the_batch(client, show, probe):
    r = _bulk(
        client,
        show,
        _item("https://y/playlist?list=a", season_number=3),
        _item("https://y/playlist?list=b", season_number=3),
    )
    assert r.status_code == 422
    assert [e["loc"][2] for e in r.json()["detail"]] == [1]
    assert _sources(client, show) == []


def test_bulk_duplicate_url_on_the_show_and_in_the_batch(client, show, probe):
    _add(client, show, "https://y/playlist?list=a", season_number=1)
    r = _bulk(
        client,
        show,
        _item("HTTPS://Y/playlist?list=a", season_number=2),
        _item("https://y/playlist?list=b", season_number=3),
        _item("https://y/playlist?list=b", season_number=4),
    )
    assert r.status_code == 422
    assert [e["loc"][2] for e in r.json()["detail"]] == [0, 2]
    assert len(_sources(client, show)) == 1


def test_bulk_probe_failure_is_reported_per_item_and_saves_nothing(client, show, probe):
    r = _bulk(
        client,
        show,
        _item("https://y/playlist?list=a", season_number=1),
        _item("https://y/bad", season_number=2),
    )
    assert r.status_code == 422
    err = r.json()["detail"][0]
    assert err["loc"][2] == 1 and "single video" in err["msg"]
    assert _sources(client, show) == []


def test_show_lists_the_season_numbers_in_use(client, show, probe, engine):
    from app.models.show import ShowSeason

    _add(client, show, "https://y/playlist?list=a", season_number=2)
    _add(client, show, "https://y/@chan", season_rule="uploader")
    with Session(engine) as s:
        s.add(ShowSeason(show_id=show["id"], season=5, key="section:shorts", title="Shorts"))
        s.commit()
    assert client.get(f"/api/shows/{show['id']}").json()["season_numbers_in_use"] == [2, 5]


def test_two_simultaneous_adds_of_the_same_source_only_one_succeeds(client, show, monkeypatch):
    import time
    from concurrent.futures import ThreadPoolExecutor

    def slow(url, **_):
        time.sleep(0.3)
        return show_listing.Probe("playlist", url, "T", [], "YoutubeTab", True)

    monkeypatch.setattr(show_listing, "probe_url", slow)
    url = "https://y/playlist?list=a"
    with ThreadPoolExecutor(2) as pool:
        single = pool.submit(_add, client, show, url, season_number=1)
        bulk = pool.submit(_bulk, client, show, _item(url, season_number=1))
        codes = sorted([single.result().status_code, bulk.result().status_code])
    assert codes in ([201, 409], [201, 422])
    assert len(_sources(client, show)) == 1


def test_bulk_refuses_an_empty_list_and_more_than_100(client, show, probe):
    assert _bulk(client, show).status_code == 422
    too_many = [_item(f"https://y/playlist?list={i}", season_number=i + 1) for i in range(101)]
    assert _bulk(client, show, *too_many).status_code == 422


def test_bulk_cuts_rule_claims_its_season_number(client, show, probe):
    r = _bulk(
        client,
        show,
        _item("https://y/playlist?list=a", season_rule="cuts", season_number=2),
        _item("https://y/playlist?list=b", season_number=2),
    )
    assert r.status_code == 422
    assert [e["loc"][2] for e in r.json()["detail"]] == [1]


def test_bulk_non_fixed_rules_skip_the_season_clash_check(client, show, probe):
    r = _bulk(
        client,
        show,
        _item("https://y/@one", season_rule="uploader", season_number=1),
        _item("https://y/@two", season_rule="year", season_number=1),
        _item("https://y/playlist?list=a", season_number=1),
    )
    assert r.status_code == 201
    assert len(r.json()) == 3


def test_show_list_leaves_season_numbers_out(client, show, probe):
    _add(client, show, "https://y/playlist?list=a", season_number=2)
    assert client.get("/api/shows").json()[0]["season_numbers_in_use"] == []


VIDEO = "https://www.youtube.com/watch?v="


def _video_row(engine, show, video_id, state, source_id=None):
    from app.models.show import ShowVideo

    with Session(engine) as s:
        s.add(ShowVideo(show_id=show["id"], video_id=video_id, state=state, source_id=source_id))
        s.commit()


def test_probe_route_reports_a_video(client, probe):
    got = client.post("/api/shows/probe", json={"url": VIDEO + "abc"}).json()
    assert (got["kind"], got["id"], got["title"], got["playlists"]) == (
        "video",
        "abc",
        "Clip abc",
        [],
    )
    assert got["supports_sections"] is False


def test_videos_route_lists_the_one_video(client, monkeypatch):
    entry = show_listing.Entry("abc", "Clip abc", VIDEO + "abc", 1, 30.0, None, "Up", "videos")
    monkeypatch.setattr(show_listing, "list_entries", lambda url, *, shorts, live: [entry])
    got = client.post("/api/shows/videos", json={"url": VIDEO + "abc"}).json()
    assert [v["video_id"] for v in got] == ["abc"]


def test_a_video_is_added_as_a_fixed_season_source(client, show, probe):
    r = _add(client, show, VIDEO + "abc", season_number=4, hold_for_review=True)
    assert r.status_code == 201
    got = r.json()
    assert (got["kind"], got["title"], got["season_rule"], got["season_number"]) == (
        "video",
        "Clip abc",
        "fixed",
        4,
    )
    assert got["hold_for_review"] is True
    assert (got["include_shorts"], got["include_live"], got["first_sync_mode"]) == (
        False,
        False,
        "all",
    )


def test_a_video_source_ignores_shorts_live_and_first_sync_choices(client, show, probe):
    got = _add(
        client,
        show,
        VIDEO + "abc",
        include_shorts=True,
        include_live=True,
        first_sync_mode="latest",
        first_sync_value="5",
    ).json()
    assert (got["include_shorts"], got["include_live"], got["first_sync_mode"]) == (
        False,
        False,
        "all",
    )
    assert got["first_sync_value"] is None


@pytest.mark.parametrize("rule", ["uploader", "year", "cuts"])
def test_a_video_source_takes_only_the_fixed_rule(client, show, probe, rule):
    r = _add(client, show, VIDEO + "abc", season_rule=rule)
    assert r.status_code == 400
    assert _sources(client, show) == []


def test_a_video_season_clash_is_refused_like_any_source(client, show, probe):
    _add(client, show, "https://y/playlist?list=a", season_number=2)
    assert _add(client, show, VIDEO + "abc", season_number=2).status_code == 409
    assert len(_sources(client, show)) == 1


def test_the_same_video_link_twice_is_refused(client, show, probe):
    assert _add(client, show, VIDEO + "abc", season_number=1).is_success
    r = _add(client, show, VIDEO + "abc", season_number=2)
    assert r.status_code == 409
    assert r.json()["detail"] == "This show already has that video"


def test_a_video_the_show_already_has_is_refused(client, show, probe, engine):
    _video_row(engine, show, "abc", "filed")
    r = _add(client, show, VIDEO + "abc")
    assert r.status_code == 409
    assert "already has that video" in r.json()["detail"]
    assert _sources(client, show) == []


@pytest.mark.parametrize("state", ["deleted", "rejected"])
def test_a_video_the_owner_removed_stays_out_and_the_refusal_says_so(
    client, show, probe, engine, state
):
    _video_row(engine, show, "abc", state)
    r = _add(client, show, VIDEO + "abc")
    assert r.status_code == 409
    assert "removed or rejected" in r.json()["detail"]
    assert _sources(client, show) == []


def test_the_unavailable_message_reaches_the_person_and_saves_nothing(client, show, monkeypatch):
    def gone(url, **_):
        raise show_listing.ListingError("That video is private, so it cannot be added.")

    monkeypatch.setattr(show_listing, "probe_url", gone)
    r = _add(client, show, VIDEO + "abc")
    assert r.status_code == 400
    assert "cannot be added" in r.json()["detail"]
    assert _sources(client, show) == []


def test_bulk_accepts_video_items(client, show, probe):
    r = _bulk(
        client,
        show,
        _item("https://y/playlist?list=a", season_number=1),
        _item(VIDEO + "abc", season_number=2, include_shorts=True, first_sync_mode="all"),
    )
    assert r.status_code == 201
    assert [s["kind"] for s in r.json()] == ["playlist", "video"]


def test_bulk_refuses_a_known_video_a_repeat_and_a_non_fixed_rule(client, show, probe, engine):
    _video_row(engine, show, "known", "filed")
    r = _bulk(
        client,
        show,
        _item(VIDEO + "known", season_number=1),
        _item(VIDEO + "new", season_number=2),
        _item("https://y/watch?v=new", season_number=3),
        _item(VIDEO + "other", season_rule="year"),
    )
    assert r.status_code == 422
    assert [e["loc"][2] for e in r.json()["detail"]] == [0, 2, 3]
    assert _sources(client, show) == []


def test_a_video_source_can_change_its_season_and_hold_but_not_its_rule(client, show, probe):
    source = _add(client, show, VIDEO + "abc", season_number=1).json()
    url = f"/api/shows/{show['id']}/sources/{source['id']}"
    got = client.patch(url, json={"season_number": 5, "hold_for_review": True}).json()
    assert (got["season_number"], got["hold_for_review"]) == (5, True)
    assert client.patch(url, json={"season_rule": "year"}).status_code == 400
    assert client.patch(url, json={"include_shorts": True}).status_code == 400
    assert client.get(f"/api/shows/{show['id']}").json()["sources"][0]["season_rule"] == "fixed"


def test_previews_of_a_video_source_work(client, show, probe, engine):
    source = _add(client, show, VIDEO + "abc").json()
    _video_row(engine, show, "abc", "filed", source["id"])
    base = f"/api/shows/{show['id']}/sources/{source['id']}"
    assert client.get(base + "/removal-preview").json() == {"videos": 1, "files": 0}
    got = client.get(base + "/change-preview", params={"include_shorts": True}).json()
    assert got["shorts"]["supported"] is False and got["shorts"]["count"] == 0
