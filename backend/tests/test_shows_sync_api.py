import pytest
from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowSource, ShowVideo
from app.services import show_health, show_sync


@pytest.fixture(autouse=True)
def _clean(engine, monkeypatch):
    calls = []
    show_health._last_run.clear()

    async def fake_run(show_id):
        calls.append(show_id)
        show_sync._active.discard(show_id)

    monkeypatch.setattr(show_sync, "run_sync", fake_run)
    show_sync._active.clear()

    def wipe():
        with Session(engine) as s:
            for model in (ShowVideo, ShowSeason, ShowSource, Show):
                s.query(model).delete()
            s.commit()

    wipe()
    yield calls
    wipe()
    show_sync._active.clear()


def _show(client, name):
    return client.post("/api/shows", json={"name": name}).json()["id"]


def test_sync_twice_at_once_is_409(client):
    show_id = _show(client, "Alpha")
    show_sync._active.add(show_id)
    assert client.post(f"/api/shows/{show_id}/sync").status_code == 409


def test_sync_starts_and_unknown_show_is_404(client, _clean):
    show_id = _show(client, "Alpha")
    assert client.post(f"/api/shows/{show_id}/sync").status_code == 202
    assert client.post("/api/shows/99999/sync").status_code == 404
    assert _clean == [show_id]


def test_sync_all_skips_active_show(client):
    busy, free = _show(client, "Alpha"), _show(client, "Beta")
    show_sync._active.add(busy)
    got = client.post("/api/shows/sync-all").json()
    assert got == {"started": [free], "skipped": [busy]}


def test_videos_route_filters_by_state_and_names_seasons(client, engine):
    show_id = _show(client, "Alpha")
    with Session(engine) as s:
        s.add(ShowSeason(show_id=show_id, season=2, key="uploader:A", title="Uploader A"))
        for vid, state in (("a", "filed"), ("b", "held")):
            s.add(
                ShowVideo(
                    show_id=show_id, video_id=vid, title=vid, season=2, episode=1, state=state
                )
            )
        s.commit()
    rows = client.get(f"/api/shows/{show_id}/videos").json()
    assert len(rows) == 2 and rows[0]["season_title"] == "Uploader A"
    held = client.get(f"/api/shows/{show_id}/videos?state=held").json()
    assert [r["video_id"] for r in held] == ["b"]


def test_videos_route_carries_the_file_path(client, engine):
    show_id = _show(client, "Alpha")
    with Session(engine) as s:
        s.add(ShowVideo(show_id=show_id, video_id="a", title="a", state="filed", path="/s/a.mkv"))
        s.commit()
    assert client.get(f"/api/shows/{show_id}/videos").json()[0]["path"] == "/s/a.mkv"


def test_show_reports_counts(client, engine):
    show_id = _show(client, "Alpha")
    with Session(engine) as s:
        s.add(
            ShowVideo(show_id=show_id, video_id="a", title="a", season=1, episode=1, state="filed")
        )
        s.add(
            ShowVideo(show_id=show_id, video_id="b", title="b", season=2, episode=1, state="held")
        )
        s.commit()
    got = client.get(f"/api/shows/{show_id}").json()
    assert (got["episode_count"], got["season_count"], got["held_count"]) == (1, 1, 1)


def test_deleting_a_show_while_it_syncs_is_409(client):
    show_id = _show(client, "Alpha")
    show_sync._active.add(show_id)
    assert client.delete(f"/api/shows/{show_id}").status_code == 409
    show_sync._active.discard(show_id)
    assert client.delete(f"/api/shows/{show_id}").status_code == 204


def test_removing_a_source_while_it_syncs_is_409(client, engine):
    show_id = _show(client, "Alpha")
    with Session(engine) as s:
        source = ShowSource(show_id=show_id, url="u", kind="playlist")
        s.add(source)
        s.commit()
        source_id = source.id
    url = f"/api/shows/{show_id}/sources/{source_id}"
    show_sync._active.add(show_id)
    assert client.delete(url).status_code == 409
    show_sync._active.discard(show_id)
    assert client.delete(url).status_code == 204


def test_videos_route_hides_videos_gone_for_good(client, engine):
    show_id = _show(client, "Alpha")
    with Session(engine) as s:
        s.add(ShowVideo(show_id=show_id, video_id="a", title="a", state="skipped"))
        s.add(
            ShowVideo(
                show_id=show_id, video_id="b", title="b", state="skipped", last_error="Private."
            )
        )
        s.commit()
    got = client.get(f"/api/shows/{show_id}/videos").json()
    assert [r["video_id"] for r in got] == ["a"]
    assert client.get(f"/api/shows/{show_id}").json()["episode_count"] == 0


def test_poster_is_served_once_it_exists(client, tmp_path):
    show_id = client.post(
        "/api/shows", json={"name": "Alpha", "folder": str(tmp_path / "Alpha")}
    ).json()["id"]
    assert client.get(f"/api/shows/{show_id}/poster").status_code == 404
    assert client.get(f"/api/shows/{show_id}").json()["has_poster"] is False
    (tmp_path / "Alpha").mkdir()
    (tmp_path / "Alpha" / "poster.jpg").write_bytes(b"jpg")
    got = client.get(f"/api/shows/{show_id}/poster")
    assert got.status_code == 200 and got.content == b"jpg"
    assert client.get(f"/api/shows/{show_id}").json()["has_poster"] is True


def test_videos_route_carries_the_failure_reason(client, engine):
    show_id = _show(client, "Alpha")
    with Session(engine) as s:
        s.add(
            ShowVideo(show_id=show_id, video_id="a", title="a", state="failed", last_error="Oops")
        )
        s.commit()
    got = client.get(f"/api/shows/{show_id}/videos").json()
    assert got[0]["last_error"] == "Oops"
