import json
import os

import pytest
from sqlalchemy.orm import Session, sessionmaker

from app.api import images as images_api
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.services import live_photo


@pytest.fixture
def exif(monkeypatch):
    state = {"ids": {}, "fail": False, "runs": 0}

    def run(cmd):
        state["runs"] += 1
        if state["fail"]:
            return None
        entries = []
        for arg in cmd[cmd.index("--") + 1 :]:
            entry = {"SourceFile": arg}
            ident = state["ids"].get(os.path.basename(arg))
            if ident:
                group = "Keys" if arg.lower().endswith(".mov") else "Apple"
                entry[f"{group}:ContentIdentifier"] = ident
            entries.append(entry)
        return json.dumps(entries)

    monkeypatch.setattr(live_photo, "_run", run)
    return state


@pytest.fixture
def make(engine, tmp_path, monkeypatch):
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr(images_api, "SessionLocal", Session)
    db = Session()
    lib = ImageLibrary(name="L", path=str(tmp_path))
    db.add(lib)
    db.commit()

    def _make(name, size=10, clip_size=None):
        p = tmp_path / name
        p.write_bytes(b"x" * size)
        if clip_size is not None:
            (tmp_path / (os.path.splitext(name)[0] + ".MOV")).write_bytes(b"m" * clip_size)
        row = ImageFile(
            library_id=lib.id,
            path=str(p),
            filename=name,
            extension=os.path.splitext(name)[1],
            size=size,
        )
        db.add(row)
        db.commit()
        return row.id

    yield _make
    db.close()


def _paired(exif, *stems):
    for stem in stems:
        exif["ids"][f"{stem}.HEIC"] = stem
        exif["ids"][f"{stem}.MOV"] = stem


def test_live_route_streams_the_paired_clip(client, make, exif):
    _paired(exif, "IMG_1")
    a = make("IMG_1.HEIC", 10, 100)
    r = client.get(f"/api/images/{a}/live")
    assert r.status_code == 200
    assert r.content == b"m" * 100


def test_live_route_404_without_a_clip(client, make, exif):
    a = make("plain.HEIC", 10)
    assert client.get(f"/api/images/{a}/live").status_code == 404
    assert client.get("/api/images/999999/live").status_code == 404


@pytest.fixture
def lookup_session(engine, monkeypatch):
    open_sessions: list = []

    class Tracked(Session):
        def __init__(self, *a, **kw):
            super().__init__(*a, **kw)
            open_sessions.append(self)

        def close(self):
            super().close()
            open_sessions.remove(self)

    monkeypatch.setattr(images_api, "SessionLocal", sessionmaker(bind=engine, class_=Tracked))
    return open_sessions


def test_live_clips_lists_only_images_with_a_clip(client, make, exif, lookup_session):
    _paired(exif, "IMG_1")
    a = make("IMG_1.HEIC", 10, 100)
    b = make("IMG_2.HEIC", 10)
    r = client.post("/api/images/live-clips", json={"ids": [a, b, 99999]})
    assert r.status_code == 200
    assert r.json() == {
        "clips": {str(a): {"clip_name": "IMG_1.MOV", "clip_size": 100, "shared": False}}
    }


def test_live_clips_flags_a_shared_clip(client, make, exif, lookup_session):
    exif["ids"].update({"IMG_1.HEIC": "S", "IMG_1.JPG": "S", "IMG_1.MOV": "S"})
    a = make("IMG_1.HEIC", 10, 100)
    make("IMG_1.JPG", 5)
    r = client.post("/api/images/live-clips", json={"ids": [a]})
    assert r.json()["clips"][str(a)]["shared"] is True


def test_live_clips_empty_list(client, exif, lookup_session):
    r = client.post("/api/images/live-clips", json={"ids": []})
    assert r.json() == {"clips": {}}
    assert exif["runs"] == 0


def test_live_clips_rejects_more_than_500_ids(client, exif, lookup_session):
    assert client.post("/api/images/live-clips", json={"ids": list(range(501))}).status_code == 422
    assert client.post("/api/images/live-clips", json={"ids": list(range(500))}).status_code == 200


def test_live_clips_requires_sign_in(anon_client):
    assert anon_client.post("/api/images/live-clips", json={"ids": []}).status_code == 401


def test_live_clips_holds_no_session_during_exiftool(
    client, make, exif, lookup_session, monkeypatch
):
    _paired(exif, "IMG_1")
    a = make("IMG_1.HEIC", 10, 100)
    real = live_photo.find_clips
    open_during = []

    def spy(paths):
        open_during.append(len(lookup_session))
        return real(paths)

    monkeypatch.setattr(images_api.live_photo, "find_clips", spy)
    assert client.post("/api/images/live-clips", json={"ids": [a]}).status_code == 200
    assert open_during == [0]


def test_live_clips_uses_one_query_per_500_ids(client, make, exif, lookup_session, engine):
    from sqlalchemy import event

    _paired(exif, "IMG_1")
    ids = [make("IMG_1.HEIC", 10, 100)] + [make(f"p{i}.jpg", 1) for i in range(4)]
    selects: list[str] = []

    def count(conn, cursor, statement, *a):
        if statement.lstrip().upper().startswith("SELECT") and "FROM images" in statement:
            selects.append(statement)

    event.listen(engine, "before_cursor_execute", count)
    try:
        r = client.post("/api/images/live-clips", json={"ids": ids})
    finally:
        event.remove(engine, "before_cursor_execute", count)
    assert list(r.json()["clips"]) == [str(ids[0])]
    assert len(selects) == 1


def test_live_clips_openapi_fields_are_described(client):
    spec = client.get("/openapi.json").json()["components"]["schemas"]
    for name in ("LiveClipsRequest", "LiveClip", "LiveClipsResponse"):
        for field, prop in spec[name]["properties"].items():
            assert prop.get("description"), f"{name}.{field}"
