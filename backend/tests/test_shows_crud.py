import pytest
from sqlalchemy.orm import Session

from app.models.settings import Setting


@pytest.fixture(autouse=True)
def _clean_shows(engine):
    from app.models.show import Show

    def wipe():
        with Session(engine) as s:
            s.query(Show).delete()
            s.query(Setting).filter(Setting.key == "shows_base_dir").delete()
            s.commit()

    wipe()
    yield
    wipe()


def _set_base(client, path):
    r = client.put("/api/shows/settings", json={"base_dir": path})
    assert r.status_code == 200


def test_create_show_freezes_folder_from_global_base(client):
    _set_base(client, "/b")
    r = client.post("/api/shows", json={"name": "Alpha"})
    assert r.status_code == 201
    show = r.json()
    assert show["folder"] == "/b/Alpha"

    _set_base(client, "/c")
    assert client.get(f"/api/shows/{show['id']}").json()["folder"] == "/b/Alpha"
    assert client.post("/api/shows", json={"name": "Beta"}).json()["folder"] == "/c/Beta"


def test_default_base_is_shows(client):
    assert client.get("/api/shows/settings").json() == {"base_dir": "/shows"}


def test_create_show_with_override_uses_override(client):
    _set_base(client, "/b")
    r = client.post("/api/shows", json={"name": "Alpha", "folder": "/elsewhere/alpha"})
    assert r.json()["folder"] == "/elsewhere/alpha"


def test_show_name_cannot_escape_base(client):
    _set_base(client, "/b")
    for name in ("../x", "a/b", ".hidden"):
        folder = client.post("/api/shows", json={"name": name}).json()["folder"]
        head, tail = folder.rsplit("/", 1)
        assert head == "/b"
        assert tail and not tail.startswith(".")
    assert client.post("/api/shows", json={"name": "///"}).status_code == 400
    assert client.post("/api/shows", json={"name": "..."}).status_code == 400


def test_duplicate_name_is_409(client):
    assert client.post("/api/shows", json={"name": "Alpha"}).status_code == 201
    assert client.post("/api/shows", json={"name": "Alpha"}).status_code == 409


def test_list_and_update(client):
    show = client.post("/api/shows", json={"name": "Alpha"}).json()
    r = client.patch(f"/api/shows/{show['id']}", json={"episode_order": "manual"})
    assert r.json()["episode_order"] == "manual"
    assert [s["name"] for s in client.get("/api/shows").json()] == ["Alpha"]
    assert client.get("/api/shows/99999").status_code == 404


def test_delete_show_removes_records_not_files(client, tmp_path):
    folder = tmp_path / "Alpha"
    folder.mkdir()
    kept = folder / "episode.mkv"
    kept.write_bytes(b"x")
    show = client.post("/api/shows", json={"name": "Alpha", "folder": str(folder)}).json()

    assert client.delete(f"/api/shows/{show['id']}").status_code == 204
    assert client.get(f"/api/shows/{show['id']}").status_code == 404
    assert kept.exists()


def test_anonymous_gets_401(anon_client):
    assert anon_client.get("/api/shows").status_code == 401
    assert anon_client.post("/api/shows", json={"name": "Alpha"}).status_code == 401
    assert anon_client.get("/api/shows/settings").status_code == 401
