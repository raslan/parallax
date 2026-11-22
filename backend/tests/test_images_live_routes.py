import json
import os

import pytest
from sqlalchemy.orm import sessionmaker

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
    """Fake the exiftool runner: basename -> ContentIdentifier. `fail` makes it error out."""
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
def make(engine, tmp_path):
    Session = sessionmaker(bind=engine)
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
    assert exif["runs"] == runs_before + 1  # one exiftool call for the whole batch
    assert sorted(os.listdir(tmp_path / "_quarantine")) == ["IMG_1.HEIC", "IMG_1.MOV", "plain.jpg"]
    assert calls == [("removal", "image", 2, 117)]

    calls.clear()
    r = client.post("/api/images/restore-bulk", json={"ids": [live, plain]})
    assert r.json() == {"restored": 2}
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
    assert r.json() == {"restored": 0}


def test_shared_clip_stays_when_one_sibling_is_quarantined(client, make, exif, calls, tmp_path):
    exif["ids"].update({"IMG_1.HEIC": "S", "IMG_1.JPG": "S", "IMG_1.MOV": "S"})
    a = make("IMG_1.HEIC", 10, 100)
    make("IMG_1.JPG", 5)
    assert client.post(f"/api/images/{a}/quarantine").status_code == 200
    assert (tmp_path / "IMG_1.MOV").exists()
    assert calls == [("removal", "image", 1, 10)]
