import pytest
from sqlalchemy.orm import Session

from app.models.settings import Setting


@pytest.fixture(autouse=True)
def _clean_shows(engine):
    from app.models.show import Show, ShowVideo

    def wipe():
        with Session(engine) as s:
            s.query(ShowVideo).delete()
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


def test_default_base_is_media_shows(client):
    assert client.get("/api/shows/settings").json() == {"base_dir": "/media/shows"}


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


def test_folders_are_normalised(client):
    r = client.post("/api/shows", json={"name": "Alpha", "folder": "/a//b/../c/"})
    assert r.json()["folder"] == "/a/c"
    show_id = r.json()["id"]
    r = client.patch(f"/api/shows/{show_id}", json={"folder": "/x/./y/"})
    assert r.json()["folder"] == "/x/y"


@pytest.mark.parametrize("other", ["/s/alpha", "/S/Alpha/Sub", "/s"])
def test_folder_equal_inside_or_around_another_show_is_409(client, other):
    assert (
        client.post("/api/shows", json={"name": "Alpha", "folder": "/s/Alpha"}).status_code == 201
    )
    r = client.post("/api/shows", json={"name": "Beta", "folder": other})
    assert r.status_code == 409
    beta = client.post("/api/shows", json={"name": "Beta", "folder": "/t/Beta"}).json()
    r = client.patch(f"/api/shows/{beta['id']}", json={"folder": other})
    assert r.status_code == 409
    assert client.get(f"/api/shows/{beta['id']}").json()["folder"] == "/t/Beta"


def test_folder_change_refused_while_videos_are_held_or_downloading(client, engine):
    from app.models.show import ShowVideo

    show = client.post("/api/shows", json={"name": "Alpha", "folder": "/s/Alpha"}).json()
    with Session(engine) as s:
        s.add(ShowVideo(show_id=show["id"], video_id="h", title="h", state="held"))
        s.commit()
    url = f"/api/shows/{show['id']}"
    assert client.patch(url, json={"folder": "/s/Other"}).status_code == 409
    assert client.patch(url, json={"folder": "/s/Alpha"}).status_code == 200
    with Session(engine) as s:
        s.query(ShowVideo).delete()
        s.add(ShowVideo(show_id=show["id"], video_id="d", title="d", state="downloading"))
        s.commit()
    assert client.patch(url, json={"folder": "/s/Other"}).status_code == 409
    with Session(engine) as s:
        s.query(ShowVideo).delete()
        s.commit()
    assert client.patch(url, json={"folder": "/s/Other"}).json()["folder"] == "/s/Other"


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


def test_create_show_in_another_base_folder(client):
    _set_base(client, "/b")
    r = client.post("/api/shows", json={"name": "Alpha: One", "base_dir": "/other/"})
    assert r.json()["folder"] == "/other/Alpha One"
    both = {"name": "Beta", "folder": "/x/Beta", "base_dir": "/other"}
    assert client.post("/api/shows", json=both).status_code == 422


def test_folder_preview_says_where_a_new_show_goes(client, tmp_path):
    _set_base(client, "/b")
    url = "/api/shows/folder-preview"

    def ask(**params):
        return client.get(url, params=params).json()

    assert ask(name="Alpha: One") == {"folder": "/b/Alpha One", "exists": False, "problem": None}
    made = client.post("/api/shows", json={"name": "Alpha: One"}).json()
    assert made["folder"] == "/b/Alpha One"
    assert "Another show" in ask(name="Alpha One")["problem"]
    (tmp_path / "Beta").mkdir()
    (tmp_path / "Beta" / "x.txt").write_text("mine")
    got = ask(name="Beta", base_dir=str(tmp_path))
    assert got == {"folder": str(tmp_path / "Beta"), "exists": True, "problem": None}
    assert ask(name="...")["folder"] is None and ask(name="...")["problem"]
    assert "full path" in ask(name="Beta", base_dir="relative")["problem"]
    assert sorted(p.name for p in tmp_path.iterdir() if p.is_dir()) == ["Beta"]
