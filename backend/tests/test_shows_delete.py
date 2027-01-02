import pytest
from sqlalchemy.orm import Session

from app.models.download import Download
from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import show_health, show_sync


@pytest.fixture(autouse=True)
def _clean(engine):
    def wipe():
        with Session(engine) as s:
            for model in (Download, ShowVideo, ShowSeason, ShowSource, Show):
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
    for d in ("Season 01", "Season 02", ".pending/sync-x"):
        (folder / d).mkdir(parents=True)
    for name in ("tvshow.nfo", "poster.jpg", "fanart.jpg", ".pending/.ignore"):
        (folder / name).write_text("x")
    for name in ("season.nfo", "folder.jpg", "a1.mp4", "a1.nfo", "a1.srt"):
        (folder / "Season 01" / name).write_text("x")
    (folder / "Season 02" / "b1.mp4").write_text("x")
    (folder / ".pending" / "sync-x" / "held.mp4").write_text("x")
    with Session(engine) as s:
        show = Show(name="Alpha", folder=str(folder))
        show.sources = [ShowSource(url="a", kind="playlist", position=0)]
        s.add(show)
        s.flush()
        src = show.sources[0].id
        s.add(ShowSeason(show_id=show.id, season=1, key="source:a"))
        s.add(ShowSeason(show_id=show.id, season=2, key="source:b"))

        def add(name, season, ep, state, path):
            s.add(
                ShowVideo(
                    show_id=show.id,
                    source_id=src,
                    video_id=name,
                    title=name,
                    season=season,
                    episode=ep,
                    state=state,
                    path=str(path) if path else None,
                )
            )

        add("a1", 1, 1, ShowVideoState.FILED, folder / "Season 01" / "a1.mp4")
        add("b1", 2, 1, ShowVideoState.FILED, folder / "Season 02" / "b1.mp4")
        add("held", None, None, ShowVideoState.HELD, folder / ".pending/sync-x/held.mp4")
        add("tomb", 1, 2, ShowVideoState.DELETED, None)
        s.add(Download(url="u", output_dir=str(folder / ".pending"), show_id=show.id))
        s.commit()
        return {"id": show.id, "folder": folder}


def _url(w, tail=""):
    return f"/api/shows/{w['id']}{tail}"


def _rows(engine, model):
    with Session(engine) as s:
        return s.query(model).count()


def test_keep_files_is_the_default_and_leaves_every_file(client, engine, world):
    assert client.delete(_url(world)).status_code == 204
    assert (world["folder"] / "Season 01" / "a1.mp4").exists()
    assert (world["folder"] / "tvshow.nfo").exists()
    assert _rows(engine, Show) == _rows(engine, ShowVideo) == _rows(engine, Download) == 0


def test_delete_files_removes_everything_tracked_and_the_folder(client, engine, world):
    assert client.delete(_url(world) + "?delete_files=true").status_code == 204
    assert not world["folder"].exists()
    assert _rows(engine, Show) == _rows(engine, ShowSeason) == _rows(engine, ShowSource) == 0


def test_an_untracked_file_keeps_its_folder_and_only_it(client, world):
    f = world["folder"]
    (f / "notes.txt").write_text("mine")
    (f / "Season 01" / "extra.mkv").write_text("mine")
    assert client.delete(_url(world) + "?delete_files=true").status_code == 204
    assert (f / "notes.txt").exists() and (f / "Season 01" / "extra.mkv").exists()
    assert not (f / "Season 01" / "a1.mp4").exists()
    assert not (f / "Season 02").exists() and not (f / ".pending").exists()
    assert not (f / "tvshow.nfo").exists()


def test_an_untracked_folder_keeps_the_show_folder(client, world):
    (world["folder"] / "Extras").mkdir()
    assert client.delete(_url(world) + "?delete_files=true").status_code == 204
    assert (world["folder"] / "Extras").is_dir()


def test_a_path_outside_the_folder_refuses_and_deletes_nothing(client, engine, world, tmp_path):
    stray = tmp_path / "stray.mp4"
    stray.write_text("x")
    with Session(engine) as s:
        s.query(ShowVideo).filter_by(video_id="b1").update({"path": str(stray)})
        s.commit()
    assert client.delete(_url(world) + "?delete_files=true").status_code == 409
    assert stray.exists() and (world["folder"] / "Season 01" / "a1.mp4").exists()
    assert _rows(engine, Show) == 1


def test_refused_while_syncing(client, engine, world):
    show_sync._active.add(world["id"])
    assert client.delete(_url(world) + "?delete_files=true").status_code == 409
    assert client.delete(_url(world)).status_code == 409
    assert _rows(engine, Show) == 1


def test_a_failed_removal_keeps_the_show_and_tombstones_what_went(
    client, engine, world, monkeypatch
):
    real = show_health.remove_files
    calls = []

    def flaky(path):
        calls.append(path)
        if len(calls) == 2:
            raise OSError("denied")
        real(path)

    monkeypatch.setattr(show_health, "remove_files", flaky)
    r = client.delete(_url(world) + "?delete_files=true")
    assert r.status_code == 500
    assert "retry" in r.json()["detail"].lower() or "again" in r.json()["detail"].lower()
    assert _rows(engine, Show) == 1
    with Session(engine) as s:
        gone = s.query(ShowVideo).filter_by(state=ShowVideoState.DELETED).count()
    assert gone == 2
    monkeypatch.setattr(show_health, "remove_files", real)
    assert client.delete(_url(world) + "?delete_files=true").status_code == 204
    assert not world["folder"].exists()


def test_unknown_show_is_404(client):
    assert client.delete("/api/shows/99999").status_code == 404
    assert client.get("/api/shows/99999/removal-preview").status_code == 404


def test_preview_counts(client, world):
    got = client.get(_url(world, "/removal-preview")).json()
    assert got == {"videos": 3, "files": 3, "folder_stays": False}
    (world["folder"] / "notes.txt").write_text("mine")
    assert client.get(_url(world, "/removal-preview")).json()["folder_stays"] is True


def test_preview_refuses_a_path_outside_the_folder(client, engine, world, tmp_path):
    with Session(engine) as s:
        s.query(ShowVideo).filter_by(video_id="b1").update({"path": str(tmp_path / "x.mp4")})
        s.commit()
    assert client.get(_url(world, "/removal-preview")).status_code == 409


def test_delete_with_files_takes_a_download_that_was_never_filed(client, engine, world):
    waiting = world["folder"] / ".pending" / "sync-x" / "w.mp4"
    waiting.write_text("x")
    with Session(engine) as s:
        d = Download(
            url="w",
            status="completed",
            output_dir=str(waiting.parent),
            output_path=str(waiting),
            show_id=world["id"],
        )
        s.add(d)
        s.flush()
        s.add(
            ShowVideo(
                show_id=world["id"], video_id="w", state=ShowVideoState.FAILED, download_id=d.id
            )
        )
        s.commit()
    assert client.get(_url(world, "/removal-preview")).json()["folder_stays"] is False
    assert client.delete(_url(world, "?delete_files=true")).status_code in (200, 204)
    assert not world["folder"].exists()
