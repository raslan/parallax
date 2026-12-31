import os

import pytest
from PIL import Image
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.observatory_db import get_obs_db
from app.services import observatory_files as of
from app.services import thumbs
from tests.obs_helpers import LibClient, add_files, add_folder

API = "/api/observatory"


@pytest.fixture
def obs(lib_env, obs_db, tmp_path, monkeypatch):
    Session = sessionmaker(bind=obs_db.get_bind())

    def override():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_obs_db] = override
    monkeypatch.setattr("app.services.thumbs.ROOT", str(tmp_path / "thumbs"))
    monkeypatch.setattr(of, "AUDIO_DIR", str(tmp_path / "audio"))
    client = LibClient(lib_env.client, lib_env)
    folder = tmp_path / "lib"
    (folder / "trip").mkdir(parents=True)
    for rel, color in (("a.jpg", (200, 30, 30)), ("trip/b.jpg", (30, 30, 200))):
        Image.new("RGB", (20, 10), color).save(folder / rel, "JPEG")
    (folder / "clip.mp4").write_bytes(b"")
    (folder / "song.mp3").write_bytes(b"x" * 10)
    client.folders[1] = add_folder(lib_env.Session, str(folder.resolve()))
    add_files(
        lib_env.Session,
        client.folders[1],
        [("a.jpg", "image"), ("trip/b.jpg", "image"), ("clip.mp4", "video"), ("song.mp3", "audio")],
    )
    client.db = obs_db
    yield client
    app.dependency_overrides.pop(get_obs_db, None)


def test_every_route_needs_signing_in(anon_client):
    for method, path in [
        ("GET", f"{API}/data"),
        ("PUT", f"{API}/favorites"),
        ("PUT", f"{API}/aliases"),
        ("PUT", f"{API}/covers"),
        ("GET", f"{API}/cover-color"),
        ("GET", f"{API}/file"),
        ("GET", f"{API}/thumbnail"),
        ("GET", f"{API}/peaks"),
        ("POST", f"{API}/cache/clear"),
    ]:
        assert anon_client.request(method, path).status_code == 401


def test_data_starts_empty(obs):
    assert obs.get(f"{API}/data").json() == {"favorites": [], "aliases": [], "covers": []}


def test_an_unknown_library_is_404_everywhere(obs):
    for r in (
        obs.get(f"{API}/data", params={"library": 9999}),
        obs.put(f"{API}/favorites", json={"library": 9999, "path": "a.jpg", "on": True}),
        obs.put(f"{API}/aliases", json={"library": 9999, "folder": "", "name": "x"}),
    ):
        assert r.status_code == 404


def test_favorite_round_trip(obs):
    r = obs.put(f"{API}/favorites", json={"path": "a.jpg", "on": True})
    assert r.status_code == 200 and r.json() == {"path": "a.jpg", "favorite": True}
    favs = obs.get(f"{API}/data").json()["favorites"]
    assert [f["path"] for f in favs] == ["a.jpg"]
    obs.put(f"{API}/favorites", json={"path": "a.jpg", "on": False})
    assert obs.get(f"{API}/data").json()["favorites"] == []


def test_unstarring_twice_is_fine_and_an_unlisted_file_cannot_be_starred(obs):
    assert obs.put(f"{API}/favorites", json={"path": "a.jpg", "on": False}).status_code == 200
    assert obs.put(f"{API}/favorites", json={"path": "a.jpg", "on": False}).status_code == 200
    assert obs.put(f"{API}/favorites", json={"path": "nope.jpg", "on": True}).status_code == 404


@pytest.mark.parametrize("bad", ["../x.jpg", "a/../b.jpg"])
def test_a_malformed_favorite_path_is_400(obs, bad):
    assert obs.put(f"{API}/favorites", json={"path": bad, "on": True}).status_code == 400


def test_alias_set_and_clear(obs):
    r = obs.put(f"{API}/aliases", json={"folder": "trip", "name": "  Holiday "})
    assert r.json() == {"folder": "trip", "name": "Holiday"}
    assert obs.get(f"{API}/data").json()["aliases"] == [{"folder": "trip", "name": "Holiday"}]
    obs.put(f"{API}/aliases", json={"folder": "trip", "name": "  "})
    assert obs.get(f"{API}/data").json()["aliases"] == []


def test_cover_set_and_clear(obs):
    r = obs.put(f"{API}/covers", json={"folder": "trip", "path": "trip/b.jpg"})
    assert r.status_code == 200
    body = r.json()
    assert body["path"] == "trip/b.jpg" and body["color"]
    assert obs.get(f"{API}/data").json()["covers"][0]["path"] == "trip/b.jpg"
    r = obs.put(f"{API}/covers", json={"folder": "trip", "path": None})
    assert r.json()["path"] is None
    assert obs.get(f"{API}/data").json()["covers"] == []


@pytest.mark.parametrize(
    ("folder", "path", "status"),
    [
        ("trip", "a.jpg", 400),
        ("", "song.mp3", 400),
        ("", "nope.jpg", 404),
        ("", "../x.jpg", 400),
    ],
)
def test_cover_validation(obs, folder, path, status):
    r = obs.put(f"{API}/covers", json={"folder": folder, "path": path})
    assert r.status_code == status


@pytest.mark.media
def test_a_video_can_be_a_cover(obs):
    r = obs.put(f"{API}/covers", json={"folder": "", "path": "clip.mp4"})
    assert r.status_code == 200


def test_cover_color_is_a_hex_colour(obs):
    r = obs.get(f"{API}/cover-color", params={"folder": "", "path": "a.jpg"})
    assert r.status_code == 200
    assert r.json()["color"].startswith("#")


def test_clear_caches_removes_every_librarys_files(obs):
    paths = []
    for file_id in (7, 8):
        path = thumbs.path_of("image", file_id)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, "wb").close()
        paths.append(path)
    r = obs.post(f"{API}/cache/clear")
    assert r.status_code == 200 and r.json() == {"removed": 2}
    assert not os.path.exists(paths[0]) and not os.path.exists(paths[1])
    assert obs.post(f"{API}/cache/clear").json() == {"removed": 0}
