"""The routes that change a show's folder."""

import os
import time

import pytest
from sqlalchemy.orm import Session, sessionmaker

from app.models.show import Show, ShowVideo
from app.services import show_health, show_relocate, show_sync


@pytest.fixture(autouse=True)
def _clean(engine, monkeypatch):
    monkeypatch.setattr(show_relocate, "SessionLocal", sessionmaker(bind=engine))

    def wipe():
        with Session(engine) as s:
            s.query(ShowVideo).delete()
            s.query(Show).delete()
            s.commit()
        show_sync._active.clear()
        show_health._running.clear()
        show_relocate._progress.clear()

    wipe()
    yield
    wipe()


@pytest.fixture
def show(client, engine, tmp_path):
    made = client.post("/api/shows", json={"name": "Alpha", "base_dir": str(tmp_path)}).json()
    season = tmp_path / "Alpha" / "Season 01"
    season.mkdir(parents=True)
    (season / "a.mp4").write_bytes(b"clip")
    (season / "mine.txt").write_text("mine")
    with Session(engine) as s:
        s.add(
            ShowVideo(
                show_id=made["id"],
                video_id="a",
                title="A",
                season=1,
                episode=1,
                state="filed",
                path=str(season / "a.mp4"),
            )
        )
        s.commit()
    (tmp_path / "new").mkdir()
    return made["id"]


def test_preview_then_move(client, show, tmp_path):
    url = f"/api/shows/{show}/folder"
    body = {"base_dir": str(tmp_path / "new"), "dry_run": True}
    seen = client.post(url, json=body).json()
    assert seen["old_folder"] == str(tmp_path / "Alpha")
    assert seen["new_folder"] == str(tmp_path / "new" / "Alpha")
    assert (seen["files"], seen["untracked"], seen["refusal"]) == (2, ["Season 01/mine.txt"], None)
    assert not seen["started"]
    assert (tmp_path / "Alpha").is_dir()

    assert client.post(url, json=body | {"dry_run": False}).json()["started"] is True
    until = time.monotonic() + 10
    while show_relocate.status(show)["active"] and time.monotonic() < until:
        time.sleep(0.01)
    assert client.get(f"/api/shows/{show}").json()["folder"] == seen["new_folder"]
    path = client.get(f"/api/shows/{show}/videos").json()[0]["path"]
    assert path.startswith(seen["new_folder"]) and os.path.isfile(path)
    assert (tmp_path / "new" / "Alpha" / "Season 01" / "mine.txt").read_text() == "mine"


def test_files_already_there(client, show, tmp_path):
    url = f"/api/shows/{show}/folder"
    body = {"base_dir": str(tmp_path / "new"), "move": False, "dry_run": True}
    seen = client.post(url, json=body).json()
    assert (seen["episodes"], seen["found"], seen["missing"]) == (1, 0, ["A"])
    os.rename(tmp_path / "Alpha", tmp_path / "new" / "Alpha")
    got = client.post(url, json=body | {"dry_run": False}).json()
    assert (got["found"], got["started"]) == (1, False)
    assert client.get(f"/api/shows/{show}").json()["missing_count"] == 0


def test_changing_the_folder_on_the_show_itself_follows_too(client, show, tmp_path):
    new = str(tmp_path / "new" / "Alpha")
    os.rename(tmp_path / "Alpha", new)
    assert client.patch(f"/api/shows/{show}", json={"folder": new}).json()["folder"] == new
    got = client.get(f"/api/shows/{show}/videos").json()[0]
    assert got["state"] == "filed" and got["path"].startswith(new)


def test_a_folder_change_and_a_sync_refuse_each_other(client, show, tmp_path):
    url = f"/api/shows/{show}/folder"
    bodies = [{"base_dir": str(tmp_path / "new"), "move": move} for move in (True, False)]
    show_sync._active.add(show)
    for body in bodies:
        got = client.post(url, json=body)
        assert got.status_code == 409 and "syncing" in got.json()["detail"]
        assert "syncing" in client.post(url, json=body | {"dry_run": True}).json()["refusal"]
    show_sync._active.clear()
    with show_health.exclusive(show):
        assert client.post(f"/api/shows/{show}/sync").status_code == 409
        for body in bodies:
            assert client.post(url, json=body).status_code == 409
    assert (tmp_path / "Alpha").is_dir() and os.listdir(tmp_path / "new") == []


def test_a_bad_base_folder_is_a_400_and_an_unknown_show_a_404(client, show):
    url = "/api/shows/{}/folder"
    assert client.post(url.format(show), json={"base_dir": "relative"}).status_code == 400
    assert client.post(url.format(99999), json={"base_dir": "/x"}).status_code == 404


def test_a_file_name_that_is_not_text_is_still_listed(client, show, tmp_path):
    (tmp_path / "Alpha" / os.fsdecode(b"odd\xff.txt")).write_text("x")
    for move in (True, False):
        body = {"base_dir": str(tmp_path / "new"), "move": move, "dry_run": True}
        got = client.post(f"/api/shows/{show}/folder", json=body)
        assert got.status_code == 200 and "odd?.txt" in got.json()["untracked"]


def test_a_new_show_does_not_get_the_move_of_a_deleted_one(client, show, tmp_path):
    show_relocate._progress[show] = show_relocate.Progress("/a", "/b", active=False, error="No")
    client.delete(f"/api/shows/{show}")
    made = client.post("/api/shows", json={"name": "Beta", "folder": str(tmp_path / "Beta")}).json()
    assert made["id"] == show and show_relocate.status(show) is None


def test_cancelling_a_move(client, show):
    url = f"/api/shows/{show}/folder/cancel"
    assert client.post(url).status_code == 409
    running = show_relocate._progress[show] = show_relocate.Progress("/a", "/b", phase="copying")
    assert client.post(url).status_code == 204 and running.cancelling
    assert client.post("/api/shows/99999/folder/cancel").status_code == 404
