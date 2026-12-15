import json
import os

import pytest
from sqlalchemy.orm import Session, sessionmaker

from app.api import images as images_api
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.services import live_photo


@pytest.fixture
def calls(monkeypatch):
    log: list[tuple] = []
    monkeypatch.setattr(images_api.stats, "record_removal", lambda *a: log.append(("removal", *a)))
    monkeypatch.setattr(images_api.stats, "record_restore", lambda *a: log.append(("restore", *a)))
    return log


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


def _filenames(engine, ids):
    with Session(engine) as s:
        return [f.filename for f in s.query(ImageFile).filter(ImageFile.id.in_(ids))]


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


def test_quarantine_moves_clip_and_credits_both(client, make, exif, calls, tmp_path):
    _paired(exif, "IMG_1")
    a = make("IMG_1.HEIC", 10, 100)
    assert client.post(f"/api/images/{a}/quarantine").status_code == 200
    q = tmp_path / "_quarantine"
    assert sorted(os.listdir(q)) == ["IMG_1.HEIC", "IMG_1.MOV"]
    assert calls == [("removal", "image", 1, 110)]


def test_restore_returns_both_and_mirrors_credit(client, make, exif, calls, tmp_path):
    _paired(exif, "IMG_1")
    a = make("IMG_1.HEIC", 10, 100)
    client.post(f"/api/images/{a}/quarantine")
    calls.clear()
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert sorted(os.listdir(tmp_path)) == ["IMG_1.HEIC", "IMG_1.MOV", "_quarantine"]
    assert calls == [("restore", "image", 110, None)]


def test_delete_live_photo_removes_both(client, make, exif, calls, tmp_path):
    _paired(exif, "IMG_1")
    a = make("IMG_1.HEIC", 10, 100)
    assert client.delete(f"/api/images/{a}").status_code == 204
    assert os.listdir(tmp_path) == []
    assert calls == [("removal", "image", 1, 110)]


def test_delete_quarantined_live_photo_removes_clip_no_credit(client, make, exif, calls, tmp_path):
    _paired(exif, "IMG_1")
    a = make("IMG_1.HEIC", 10, 100)
    client.post(f"/api/images/{a}/quarantine")
    calls.clear()
    assert client.delete(f"/api/images/{a}").status_code == 204
    assert not (tmp_path / "_quarantine").exists()
    assert calls == []


def test_bulk_mix_of_live_and_plain(client, make, exif, calls, tmp_path):
    _paired(exif, "IMG_1")
    live = make("IMG_1.HEIC", 10, 100)
    plain = make("plain.jpg", 7)
    runs_before = exif["runs"]
    r = client.post("/api/images/quarantine-bulk", json={"ids": [live, plain]})
    assert r.json() == {"moved": 2}
    assert exif["runs"] == runs_before + 1
    assert sorted(os.listdir(tmp_path / "_quarantine")) == ["IMG_1.HEIC", "IMG_1.MOV", "plain.jpg"]
    assert calls == [("removal", "image", 2, 117)]

    calls.clear()
    r = client.post("/api/images/restore-bulk", json={"ids": [live, plain]})
    assert r.json() == {"restored": 2, "skipped": 0}
    assert calls == [("restore", "image", 110, None), ("restore", "image", 7, None)]
    assert sorted(os.listdir(tmp_path)) == ["IMG_1.HEIC", "IMG_1.MOV", "_quarantine", "plain.jpg"]

    calls.clear()
    r = client.post("/api/images/delete-bulk", json={"ids": [live, plain]})
    assert r.json() == {"deleted": 2}
    assert [p for p in os.listdir(tmp_path) if p != "_quarantine"] == []
    assert calls == [("removal", "image", 2, 117)]


def test_exiftool_failure_behaves_as_plain(client, make, exif, calls, tmp_path):
    _paired(exif, "IMG_1")
    exif["fail"] = True
    a = make("IMG_1.HEIC", 10, 100)
    assert client.post(f"/api/images/{a}/quarantine").status_code == 200
    assert (tmp_path / "IMG_1.MOV").exists()
    assert calls == [("removal", "image", 1, 10)]


def test_restore_conflict_on_clip_name_is_409_and_moves_nothing(
    client, make, exif, calls, tmp_path
):
    _paired(exif, "IMG_1")
    a = make("IMG_1.HEIC", 10, 100)
    client.post(f"/api/images/{a}/quarantine")
    (tmp_path / "IMG_1.MOV").write_bytes(b"other")
    calls.clear()
    r = client.post(f"/api/images/{a}/restore")
    assert r.status_code == 409
    assert "IMG_1.MOV already exists at the original location" in r.json()["detail"]
    assert sorted(os.listdir(tmp_path / "_quarantine")) == ["IMG_1.HEIC", "IMG_1.MOV"]
    assert calls == []
    r = client.post("/api/images/restore-bulk", json={"ids": [a]})
    assert r.json() == {"restored": 0, "skipped": 1}


def test_shared_clip_stays_when_one_sibling_is_quarantined(client, make, exif, calls, tmp_path):
    exif["ids"].update({"IMG_1.HEIC": "S", "IMG_1.JPG": "S", "IMG_1.MOV": "S"})
    a = make("IMG_1.HEIC", 10, 100)
    make("IMG_1.JPG", 5)
    assert client.post(f"/api/images/{a}/quarantine").status_code == 200
    assert (tmp_path / "IMG_1.MOV").exists()
    assert calls == [("removal", "image", 1, 10)]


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


def _fail_on(monkeypatch, target, attr, name):
    real = getattr(target, attr)

    def wrapper(src, *a, **k):
        if os.path.basename(str(src)) == name:
            raise OSError("drive vanished")
        return real(src, *a, **k)

    monkeypatch.setattr(target, attr, wrapper)


def _three(make):
    return [make(f"p{i}.jpg", 10 * (i + 1)) for i in range(3)]


def test_bulk_quarantine_keeps_going_and_commits_on_failure(
    client, make, exif, calls, tmp_path, monkeypatch
):
    from app.services import image_quarantine

    ids = _three(make)
    _fail_on(monkeypatch, image_quarantine.shutil, "move", "p1.jpg")
    r = client.post("/api/images/quarantine-bulk", json={"ids": ids})
    assert r.status_code == 500
    assert "p1.jpg" in r.json()["detail"]
    assert sorted(os.listdir(tmp_path / "_quarantine")) == ["p0.jpg", "p2.jpg"]
    assert (tmp_path / "p1.jpg").exists()
    assert calls == [("removal", "image", 2, 40)]
    listed = client.get("/api/images/quarantined").json()
    assert sorted(i["filename"] for i in listed if i["id"] in ids) == ["p0.jpg", "p2.jpg"]


def test_bulk_restore_keeps_going_and_commits_on_failure(
    client, make, exif, calls, tmp_path, monkeypatch
):
    from app.services import image_quarantine

    ids = _three(make)
    client.post("/api/images/quarantine-bulk", json={"ids": ids})
    calls.clear()
    _fail_on(monkeypatch, image_quarantine.shutil, "move", "p1.jpg")
    r = client.post("/api/images/restore-bulk", json={"ids": ids})
    assert r.status_code == 500
    assert "p1.jpg" in r.json()["detail"]
    assert (tmp_path / "p0.jpg").exists() and (tmp_path / "p2.jpg").exists()
    assert os.listdir(tmp_path / "_quarantine") == ["p1.jpg"]
    assert calls == [("restore", "image", 10, None), ("restore", "image", 30, None)]
    listed = client.get("/api/images/quarantined").json()
    assert [i["filename"] for i in listed if i["id"] in ids] == ["p1.jpg"]


def test_bulk_delete_keeps_going_and_commits_on_failure(
    client, make, engine, exif, calls, tmp_path, monkeypatch
):
    ids = _three(make)
    _fail_on(monkeypatch, os, "remove", "p1.jpg")
    r = client.post("/api/images/delete-bulk", json={"ids": ids})
    assert r.status_code == 500
    assert "p1.jpg" in r.json()["detail"]
    assert os.listdir(tmp_path) == ["p1.jpg"]
    assert calls == [("removal", "image", 2, 40)]
    assert _filenames(engine, ids) == ["p1.jpg"]


def test_bulk_delete_survives_a_thumbnail_that_will_not_go(
    client, make, engine, exif, calls, tmp_path, monkeypatch
):
    ids = _three(make)
    thumbs = tmp_path / "thumbs"
    thumbs.mkdir()
    monkeypatch.setattr(images_api, "THUMBNAIL_DIR", str(thumbs))
    for i in ids:
        (thumbs / f"{i}.jpg").write_bytes(b"t")
    _fail_on(monkeypatch, os, "remove", f"{ids[1]}.jpg")
    r = client.post("/api/images/delete-bulk", json={"ids": ids})
    assert r.status_code == 200
    assert r.json() == {"deleted": 3}
    assert [p for p in os.listdir(tmp_path) if p != "thumbs"] == []
    assert calls == [("removal", "image", 3, 60)]
    assert _filenames(engine, ids) == []


def _shared(exif, make):
    exif["ids"].update({"IMG_1.HEIC": "S", "IMG_1.JPG": "S", "IMG_1.MOV": "S"})
    heic = make("IMG_1.HEIC", 10, 100)
    jpg = make("IMG_1.JPG", 5)
    return heic, jpg


def test_delete_route_leaves_a_shared_clip(client, make, exif, calls, tmp_path):
    heic, _ = _shared(exif, make)
    assert client.delete(f"/api/images/{heic}").status_code == 204
    assert sorted(os.listdir(tmp_path)) == ["IMG_1.JPG", "IMG_1.MOV"]
    assert calls == [("removal", "image", 1, 10)]


def test_restore_route_leaves_a_shared_clip(client, make, exif, calls, tmp_path):
    heic, _ = _shared(exif, make)
    client.post(f"/api/images/{heic}/quarantine")
    calls.clear()
    assert client.post(f"/api/images/{heic}/restore").status_code == 200
    assert sorted(os.listdir(tmp_path)) == ["IMG_1.HEIC", "IMG_1.JPG", "IMG_1.MOV", "_quarantine"]
    assert os.listdir(tmp_path / "_quarantine") == []
    assert calls == [("restore", "image", 10, None)]


def test_delete_route_with_exiftool_failure_leaves_the_clip(client, make, exif, calls, tmp_path):
    _paired(exif, "IMG_1")
    exif["fail"] = True
    a = make("IMG_1.HEIC", 10, 100)
    assert client.delete(f"/api/images/{a}").status_code == 204
    assert os.listdir(tmp_path) == ["IMG_1.MOV"]
    assert calls == [("removal", "image", 1, 10)]


def test_bulk_routes_with_exiftool_failure_leave_the_clips(client, make, exif, calls, tmp_path):
    _paired(exif, "IMG_1", "IMG_2")
    exif["fail"] = True
    a = make("IMG_1.HEIC", 10, 100)
    b = make("IMG_2.HEIC", 20, 200)
    r = client.post("/api/images/quarantine-bulk", json={"ids": [a]})
    assert r.json() == {"moved": 1}
    assert sorted(os.listdir(tmp_path / "_quarantine")) == ["IMG_1.HEIC"]
    assert (tmp_path / "IMG_1.MOV").exists()
    assert calls == [("removal", "image", 1, 10)]
    r = client.post("/api/images/delete-bulk", json={"ids": [b]})
    assert r.json() == {"deleted": 1}
    assert not (tmp_path / "IMG_2.HEIC").exists() and (tmp_path / "IMG_2.MOV").exists()
    assert calls[-1] == ("removal", "image", 1, 20)


def test_bulk_restore_conflict_still_restores_the_others(client, make, exif, calls, tmp_path):
    _paired(exif, "IMG_1")
    live = make("IMG_1.HEIC", 10, 100)
    plain = make("plain.jpg", 7)
    client.post("/api/images/quarantine-bulk", json={"ids": [live, plain]})
    (tmp_path / "IMG_1.MOV").write_bytes(b"other")
    calls.clear()
    r = client.post("/api/images/restore-bulk", json={"ids": [live, plain]})
    assert r.status_code == 200
    assert r.json() == {"restored": 1, "skipped": 1}
    assert (tmp_path / "plain.jpg").exists()
    assert sorted(os.listdir(tmp_path / "_quarantine")) == ["IMG_1.HEIC", "IMG_1.MOV"]
    assert calls == [("restore", "image", 7, None)]


def test_renamed_stem_quarantined_pair_restores_under_its_original_names(
    client, make, exif, calls, tmp_path
):
    _paired(exif, "IMG_1")
    first = make("IMG_1.HEIC", 10, 100)
    client.post(f"/api/images/{first}/quarantine")
    second = make("IMG_1.HEIC", 20, 200)
    client.post(f"/api/images/{second}/quarantine")
    renamed = f"IMG_1_{second}"
    assert sorted(os.listdir(tmp_path / "_quarantine")) == sorted(
        ["IMG_1.HEIC", "IMG_1.MOV", f"{renamed}.HEIC", f"{renamed}.MOV"]
    )
    exif["ids"].update({f"{renamed}.HEIC": "R", f"{renamed}.MOV": "R"})
    calls.clear()
    assert client.post(f"/api/images/{second}/restore").status_code == 200
    assert sorted(p for p in os.listdir(tmp_path) if p != "_quarantine") == [
        "IMG_1.HEIC",
        "IMG_1.MOV",
    ]
    assert (tmp_path / "IMG_1.MOV").stat().st_size == 200
    assert calls == [("restore", "image", 220, None)]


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
