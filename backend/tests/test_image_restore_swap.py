"""Restoring a quarantined image swaps it back over the processed copy, like video's restore."""

import json
import os
import shutil

import pytest
from sqlalchemy.orm import sessionmaker

from app.api import images as images_api
from app.models.image import ImageDetection, ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.services import image_quarantine as iq
from app.services import image_scanner, live_photo


@pytest.fixture
def calls(monkeypatch):
    log: list[tuple] = []
    monkeypatch.setattr(images_api.stats, "record_removal", lambda *a: None)
    monkeypatch.setattr(images_api.stats, "record_restore", lambda *a: log.append(a))
    return log


@pytest.fixture
def exif(monkeypatch):
    ids: dict[str, str] = {}

    def run(cmd):
        entries = []
        for arg in cmd[cmd.index("--") + 1 :]:
            entry = {"SourceFile": arg}
            ident = ids.get(os.path.basename(arg))
            if ident:
                group = "Keys" if arg.lower().endswith(".mov") else "Apple"
                entry[f"{group}:ContentIdentifier"] = ident
            entries.append(entry)
        return json.dumps(entries)

    monkeypatch.setattr(live_photo, "_run", run)
    return ids


@pytest.fixture
def lib(engine, tmp_path, monkeypatch):
    monkeypatch.setattr(image_scanner, "THUMBNAIL_DIR", str(tmp_path / "thumbs"))
    (tmp_path / "thumbs").mkdir()
    Session = sessionmaker(bind=engine)

    class Lib:
        def __init__(self):
            with Session() as db:
                row = ImageLibrary(name="L", path=str(tmp_path))
                db.add(row)
                db.commit()
                self.id = row.id

        def add(self, name, size):
            p = tmp_path / name
            p.write_bytes(b"x" * size)
            with Session() as db:
                row = ImageFile(
                    library_id=self.id,
                    path=str(p),
                    filename=name,
                    extension=os.path.splitext(name)[1],
                    size=size,
                )
                db.add(row)
                db.commit()
                return row.id

        def rows(self):
            with Session() as db:
                rows = db.query(ImageFile).filter(ImageFile.library_id == self.id)
                return {r.path: r.status for r in rows}

        def detections(self):
            with Session() as db:
                return db.query(ImageDetection).count()

    lib = Lib()
    yield lib
    # The engine is shared by the session: leave no rows for tests that list every image.
    with Session() as db:
        ids = [r.id for r in db.query(ImageFile).filter(ImageFile.library_id == lib.id)]
        db.query(ImageDetection).filter(ImageDetection.image_id.in_(ids)).delete()
        db.query(ImageFile).filter(ImageFile.library_id == lib.id).delete()
        db.query(ImageLibrary).filter(ImageLibrary.id == lib.id).delete()
        db.commit()


def _quarantined(client, lib, name, size):
    image_id = lib.add(name, size)
    assert client.post(f"/api/images/{image_id}/quarantine").status_code == 200
    return image_id


def _thumb(tmp_path, image_id):
    p = tmp_path / "thumbs" / f"{image_id}.jpg"
    p.write_bytes(b"t")
    return p


def test_same_path_result_is_swapped_out(client, lib, calls, tmp_path):
    a = _quarantined(client, lib, "a.jpg", 100)
    result = lib.add("a.jpg", 40)
    thumb = _thumb(tmp_path, result)
    calls.clear()
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert (tmp_path / "a.jpg").read_bytes() == b"x" * 100
    assert not (tmp_path / "_quarantine" / "a.jpg").exists()
    assert not thumb.exists()
    assert lib.rows() == {str(tmp_path / "a.jpg"): ImageStatus.SCANNED}
    assert calls == [("image", 100, 40)]
    assert sorted(os.listdir(tmp_path)) == ["_quarantine", "a.jpg", "thumbs"]


def test_different_extension_same_stem_result_is_swapped_out(client, lib, calls, tmp_path):
    a = _quarantined(client, lib, "IMG_1.heic", 100)
    lib.add("IMG_1.jpg", 30)
    calls.clear()
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert not (tmp_path / "IMG_1.jpg").exists()
    assert (tmp_path / "IMG_1.heic").read_bytes() == b"x" * 100
    assert list(lib.rows()) == [str(tmp_path / "IMG_1.heic")]
    assert calls == [("image", 100, 30)]


def test_replacement_detections_go_too(client, lib, engine):
    a = _quarantined(client, lib, "a.jpg", 100)
    result = lib.add("a.jpg", 40)
    with sessionmaker(bind=engine)() as db:
        db.add(ImageDetection(image_id=result, label="X", confidence=0.5))
        db.commit()
    assert lib.detections() == 1
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert lib.detections() == 0


def test_no_replacement_refunds_plain_original_size(client, lib, calls):
    a = _quarantined(client, lib, "a.jpg", 100)
    calls.clear()
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert calls == [("image", 100, None)]


def test_stem_match_is_exact(client, lib, calls, tmp_path):
    a = _quarantined(client, lib, "a.jpg", 100)
    lib.add("a.b.jpg", 5)  # a different stem
    lib.add("a_.jpg", 5)  # a LIKE wildcard lookalike
    sub = tmp_path / "sub"
    sub.mkdir()
    (sub / "a.png").write_bytes(b"s")  # another folder
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert (tmp_path / "a.b.jpg").exists() and (tmp_path / "a_.jpg").exists()
    assert (sub / "a.png").exists()
    assert len(lib.rows()) == 3


def test_untracked_file_at_destination_is_still_a_conflict(client, lib, calls, tmp_path):
    a = _quarantined(client, lib, "a.jpg", 100)
    (tmp_path / "a.jpg").write_bytes(b"unrelated")
    calls.clear()
    r = client.post(f"/api/images/{a}/restore")
    assert r.status_code == 409
    assert "a.jpg already exists at the original location" in r.json()["detail"]
    assert (tmp_path / "a.jpg").read_bytes() == b"unrelated"
    assert (tmp_path / "_quarantine" / "a.jpg").exists()
    assert calls == []


def test_restore_all_mixed_outcomes(client, lib, calls, tmp_path):
    swap = _quarantined(client, lib, "swap.jpg", 100)
    lib.add("swap.jpg", 60)
    plain = _quarantined(client, lib, "plain.jpg", 50)
    blocked = _quarantined(client, lib, "blocked.jpg", 70)
    (tmp_path / "blocked.jpg").write_bytes(b"unrelated")
    calls.clear()
    r = client.post("/api/images/restore-bulk", json={"ids": [swap, plain, blocked]})
    assert r.status_code == 200
    assert r.json() == {"restored": 2, "skipped": 1}
    assert calls == [("image", 100, 60), ("image", 50, None)]
    assert (tmp_path / "swap.jpg").read_bytes() == b"x" * 100
    assert (tmp_path / "blocked.jpg").read_bytes() == b"unrelated"


def test_live_photo_pair_swaps_with_its_clip(client, lib, exif, calls, tmp_path):
    exif["IMG_1.HEIC"] = exif["IMG_1.MOV"] = "ID"
    heic = lib.add("IMG_1.HEIC", 10)
    (tmp_path / "IMG_1.MOV").write_bytes(b"m" * 100)
    assert client.post(f"/api/images/{heic}/quarantine").status_code == 200
    lib.add("IMG_1.jpg", 4)  # the Remove the motion result: renamed stem, no clip
    calls.clear()
    assert client.post(f"/api/images/{heic}/restore").status_code == 200
    assert sorted(os.listdir(tmp_path)) == ["IMG_1.HEIC", "IMG_1.MOV", "_quarantine", "thumbs"]
    assert calls == [("image", 110, 4)]


def test_clip_destination_taken_is_a_conflict_and_keeps_the_replacement(
    client, lib, exif, calls, tmp_path
):
    exif["IMG_1.HEIC"] = exif["IMG_1.MOV"] = "ID"
    heic = lib.add("IMG_1.HEIC", 10)
    (tmp_path / "IMG_1.MOV").write_bytes(b"m" * 100)
    client.post(f"/api/images/{heic}/quarantine")
    lib.add("IMG_1.jpg", 4)
    (tmp_path / "IMG_1.MOV").write_bytes(b"other")  # a clip now sits beside the result
    r = client.post(f"/api/images/{heic}/restore")
    assert r.status_code == 409
    assert (tmp_path / "IMG_1.jpg").exists()
    assert (tmp_path / "_quarantine" / "IMG_1.HEIC").exists()
    assert client.post("/api/images/restore-bulk", json={"ids": [heic]}).json() == {
        "restored": 0,
        "skipped": 1,
    }


def test_failed_swap_keeps_the_replacement(client, lib, engine, tmp_path, monkeypatch):
    a = _quarantined(client, lib, "a.jpg", 100)
    lib.add("a.jpg", 40)
    real = shutil.move

    def flaky(src, dst):
        if os.path.dirname(src).endswith("_quarantine"):
            raise OSError("disk says no")
        return real(src, dst)

    monkeypatch.setattr(iq.shutil, "move", flaky)
    db = sessionmaker(bind=engine)()
    try:
        f = db.get(ImageFile, a)
        with pytest.raises(OSError):
            iq.restore_swapping(db, f, None)
        db.rollback()
    finally:
        db.close()
    assert (tmp_path / "a.jpg").read_bytes() == b"x" * 40
    assert (tmp_path / "_quarantine" / "a.jpg").read_bytes() == b"x" * 100
    assert len(lib.rows()) == 2
    assert not [n for n in os.listdir(tmp_path) if n.endswith(".restoring")]
