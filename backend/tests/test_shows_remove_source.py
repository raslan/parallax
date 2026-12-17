import os

import pytest
from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import show_sync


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
    folder = tmp_path / "Alpha"
    (folder / "Season 01").mkdir(parents=True)
    (folder / "Season 02").mkdir()
    (folder / ".pending").mkdir()
    (folder / "Season 02" / "season.nfo").write_text("x")
    ids: dict[str, int] = {}
    with Session(engine) as s:
        show = Show(name="Alpha", folder=str(folder))
        show.sources = [
            ShowSource(url="a", kind="playlist", position=0),
            ShowSource(url="b", kind="playlist", position=1),
        ]
        s.add(show)
        s.flush()
        a, b = show.sources[0].id, show.sources[1].id
        s.add(ShowSeason(show_id=show.id, season=1, key="source:a"))
        s.add(ShowSeason(show_id=show.id, season=2, key="source:b"))

        def add(name, source, season, ep, state, path):
            if path:
                path.write_bytes(b"clip")
            v = ShowVideo(
                show_id=show.id,
                source_id=source,
                video_id=name,
                title=name,
                season=season,
                episode=ep,
                state=state,
                path=str(path) if path else None,
            )
            s.add(v)
            s.flush()
            ids[name] = v.id

        add("a1", a, 1, 1, ShowVideoState.FILED, folder / "Season 01" / "a1.mp4")
        (folder / "Season 01" / "a1.srt").write_text("s")
        add("a2", a, 1, 2, ShowVideoState.MISSING, folder / "Season 01" / "gone.mp4")
        os.remove(folder / "Season 01" / "gone.mp4")
        add("held", a, None, None, ShowVideoState.HELD, folder / ".pending" / "held.mp4")
        add("rej", a, None, None, ShowVideoState.REJECTED, None)
        add("skip", a, None, None, ShowVideoState.SKIPPED, None)
        add("fail", a, None, None, ShowVideoState.FAILED, None)
        add("tomb", a, 1, 3, ShowVideoState.DELETED, None)
        add("b1", b, 2, 1, ShowVideoState.FILED, folder / "Season 02" / "b1.mp4")
        s.commit()
        return {"show": show.id, "a": a, "b": b, "folder": folder, "ids": ids}


def _url(w, key="a"):
    return f"/api/shows/{w['show']}/sources/{w[key]}"


def _names(engine):
    with Session(engine) as s:
        return {v.video_id for v in s.query(ShowVideo)}


def test_remove_keeps_the_videos_by_default(client, engine, world):
    assert client.delete(_url(world)).status_code == 204
    assert _names(engine) >= {"a1", "held", "b1"}
    assert (world["folder"] / "Season 01" / "a1.mp4").exists()


def test_preview_counts_the_videos_and_files(client, world):
    got = client.get(_url(world) + "/removal-preview").json()
    assert got == {"videos": 6, "files": 2}


def test_delete_videos_removes_files_records_and_empty_seasons(client, engine, world):
    f = world["folder"]
    assert client.delete(_url(world) + "?delete_videos=true").status_code == 204
    assert not (f / "Season 01" / "a1.mp4").exists()
    assert not (f / "Season 01" / "a1.srt").exists()
    assert not (f / ".pending" / "held.mp4").exists()
    assert _names(engine) == {"tomb", "b1"}
    assert (f / "Season 02" / "b1.mp4").exists()
    assert (f / "Season 02" / "season.nfo").exists()
    with Session(engine) as s:
        assert {r.season for r in s.query(ShowSeason)} == {1, 2}


def test_an_emptied_season_loses_its_folder_and_registry_row(client, engine, world):
    with Session(engine) as s:
        s.query(ShowVideo).filter_by(video_id="tomb").delete()
        s.commit()
    f = world["folder"]
    (f / "Season 01" / "season.nfo").write_text("x")
    assert client.delete(_url(world) + "?delete_videos=true").status_code == 204
    assert not (f / "Season 01").exists()
    with Session(engine) as s:
        assert {r.season for r in s.query(ShowSeason)} == {2}
    assert (f / "Season 02").exists()


def test_delete_videos_is_refused_while_syncing(client, engine, world):
    show_sync._active.add(world["show"])
    assert client.delete(_url(world) + "?delete_videos=true").status_code == 409
    assert "a1" in _names(engine)


def test_a_file_outside_the_show_folder_is_left_and_nothing_goes(client, engine, world, tmp_path):
    stray = tmp_path / "stray.mp4"
    stray.write_bytes(b"x")
    with Session(engine) as s:
        s.query(ShowVideo).filter_by(video_id="a1").update({"path": str(stray)})
        s.commit()
    assert client.delete(_url(world) + "?delete_videos=true").status_code == 409
    assert stray.exists()
    assert "a1" in _names(engine)
    assert len(client.get(f"/api/shows/{world['show']}").json()["sources"]) == 2
