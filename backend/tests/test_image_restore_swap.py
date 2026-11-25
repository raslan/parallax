"""Restore swaps the original back over the exact file Parallax made for it, and only that file."""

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

        def add(self, name, size, data=None):
            p = tmp_path / name
            p.write_bytes(data if data is not None else b"x" * size)
            with Session() as db:
                row = ImageFile(
                    library_id=self.id,
                    path=str(p),
                    filename=name,
                    extension=os.path.splitext(name)[1],
                    size=p.stat().st_size,
                )
                db.add(row)
                db.commit()
                return row.id

        def link(self, original_id, result_name):
            """Record `result_name` (as it is on disk now) as the file made for the original."""
            p = str(tmp_path / result_name)
            with Session() as db:
                iq.record_result(
                    db.get(ImageFile, original_id), p, os.path.getsize(p), iq.file_sha256(p)
                )
                db.commit()

        def get(self, image_id):
            with Session() as db:
                r = db.get(ImageFile, image_id)
                return None if r is None else (r.path, r.status, r.restore_result_path)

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


def _quarantined(client, lib, name, size=None, data=None):
    image_id = lib.add(name, size or len(data), data)
    assert client.post(f"/api/images/{image_id}/quarantine").status_code == 200
    return image_id


def _thumb(tmp_path, image_id):
    p = tmp_path / "thumbs" / f"{image_id}.jpg"
    p.write_bytes(b"t")
    return p


def test_exact_result_at_the_same_path_is_swapped_out(client, lib, calls, tmp_path):
    a = _quarantined(client, lib, "a.jpg", 100)
    result = lib.add("a.jpg", 40)
    lib.link(a, "a.jpg")
    thumb = _thumb(tmp_path, result)
    calls.clear()
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert (tmp_path / "a.jpg").read_bytes() == b"x" * 100
    assert not (tmp_path / "_quarantine" / "a.jpg").exists()
    assert not thumb.exists()
    assert lib.rows() == {str(tmp_path / "a.jpg"): ImageStatus.SCANNED}
    assert lib.get(a)[2] is None  # the link is cleared
    assert calls == [("image", 100, 40)]
    assert sorted(os.listdir(tmp_path)) == ["_quarantine", "a.jpg", "thumbs"]


def test_exact_result_at_a_different_path_is_swapped_out(client, lib, calls, tmp_path):
    a = _quarantined(client, lib, "IMG_1.heic", 100)
    lib.add("IMG_1.jpg", 30)
    lib.link(a, "IMG_1.jpg")
    calls.clear()
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert not (tmp_path / "IMG_1.jpg").exists()
    assert (tmp_path / "IMG_1.heic").read_bytes() == b"x" * 100
    assert list(lib.rows()) == [str(tmp_path / "IMG_1.heic")]
    assert calls == [("image", 100, 30)]


def test_result_detections_go_too(client, lib, engine):
    a = _quarantined(client, lib, "a.jpg", 100)
    result = lib.add("a.jpg", 40)
    lib.link(a, "a.jpg")
    with sessionmaker(bind=engine)() as db:
        db.add(ImageDetection(image_id=result, label="X", confidence=0.5))
        db.commit()
    assert lib.detections() == 1
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert lib.detections() == 0


def test_a_row_with_no_link_restores_plainly_and_refunds_the_original(client, lib, calls):
    a = _quarantined(client, lib, "a.jpg", 100)
    calls.clear()
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert calls == [("image", 100, None)]


def test_no_link_and_a_file_in_the_way_is_a_conflict(client, lib, calls, tmp_path):
    a = _quarantined(client, lib, "a.jpg", 100)
    lib.add("a.jpg", 40)  # even a library file: nothing recorded says Parallax made it
    calls.clear()
    r = client.post(f"/api/images/{a}/restore")
    assert r.status_code == 409
    assert "a.jpg already exists at the original location" in r.json()["detail"]
    assert (tmp_path / "a.jpg").read_bytes() == b"x" * 40
    assert (tmp_path / "_quarantine" / "a.jpg").exists()
    assert calls == []


def test_an_untracked_file_in_the_way_is_a_conflict(client, lib, tmp_path):
    a = _quarantined(client, lib, "a.jpg", 100)
    (tmp_path / "a.jpg").write_bytes(b"unrelated")
    assert client.post(f"/api/images/{a}/restore").status_code == 409
    assert (tmp_path / "a.jpg").read_bytes() == b"unrelated"


def test_an_unrelated_same_stem_file_is_never_deleted(client, lib, calls, tmp_path):
    # IMG_1.HEIC and IMG_1.JPG are separate photos; nothing links them.
    a = _quarantined(client, lib, "IMG_1.HEIC", 100)
    lib.add("IMG_1.JPG", 5)
    raw = lib.add("IMG_1.dng", 7)
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert (tmp_path / "IMG_1.HEIC").read_bytes() == b"x" * 100
    assert (tmp_path / "IMG_1.JPG").read_bytes() == b"x" * 5
    assert (tmp_path / "IMG_1.dng").read_bytes() == b"x" * 7
    assert lib.get(raw) is not None and len(lib.rows()) == 3


def test_a_linked_result_never_takes_a_same_stem_neighbour_with_it(client, lib, tmp_path):
    a = _quarantined(client, lib, "IMG_1.HEIC", 100)
    lib.add("IMG_1.JPG", 5)  # an unrelated photo
    lib.add("IMG_1_1.jpg", 9, b"result-bytes")  # what Compress really wrote
    lib.link(a, "IMG_1_1.jpg")
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert (tmp_path / "IMG_1.JPG").exists()
    assert not (tmp_path / "IMG_1_1.jpg").exists()


def test_a_changed_result_at_the_original_path_is_a_conflict_and_stays(
    client, lib, calls, tmp_path
):
    a = _quarantined(client, lib, "a.jpg", 100)
    lib.add("a.jpg", 40)
    lib.link(a, "a.jpg")
    (tmp_path / "a.jpg").write_bytes(b"y" * 40)  # same size, edited bytes
    calls.clear()
    r = client.post(f"/api/images/{a}/restore")
    assert r.status_code == 409
    assert "was changed after Parallax made it" in r.json()["detail"]
    assert (tmp_path / "a.jpg").read_bytes() == b"y" * 40
    assert (tmp_path / "_quarantine" / "a.jpg").exists()
    assert lib.get(a)[2] is not None
    assert calls == []


def test_a_resized_result_is_also_changed(client, lib, tmp_path):
    a = _quarantined(client, lib, "a.jpg", 100)
    lib.add("a.jpg", 40)
    lib.link(a, "a.jpg")
    (tmp_path / "a.jpg").write_bytes(b"x" * 41)
    assert client.post(f"/api/images/{a}/restore").status_code == 409
    assert (tmp_path / "a.jpg").read_bytes() == b"x" * 41


def test_a_changed_result_elsewhere_is_left_alone(client, lib, calls, tmp_path):
    a = _quarantined(client, lib, "IMG_1.heic", 100)
    result = lib.add("IMG_1.jpg", 30)
    lib.link(a, "IMG_1.jpg")
    (tmp_path / "IMG_1.jpg").write_bytes(b"edited")
    calls.clear()
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert (tmp_path / "IMG_1.heic").read_bytes() == b"x" * 100
    assert (tmp_path / "IMG_1.jpg").read_bytes() == b"edited"
    assert lib.get(result) is not None
    assert calls == [("image", 100, None)]


def test_a_result_the_user_deleted_restores_plainly(client, lib, calls, tmp_path):
    a = _quarantined(client, lib, "a.jpg", 100)
    lib.add("a.jpg", 40)
    lib.link(a, "a.jpg")
    os.remove(tmp_path / "a.jpg")
    calls.clear()
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert (tmp_path / "a.jpg").read_bytes() == b"x" * 100
    assert calls == [("image", 100, None)]


def test_chain_a_then_b_then_c_never_deletes_what_it_did_not_make(client, lib, calls, tmp_path):
    a = _quarantined(client, lib, "a.jpg", data=b"AAA")
    b = lib.add("a.jpg", 0, b"BBBB")  # Compress made B from A
    lib.link(a, "a.jpg")
    assert client.post(f"/api/images/{b}/quarantine").status_code == 200
    lib.add("a.jpg", 0, b"CCCCC")  # a second Compress made C from B
    lib.link(b, "a.jpg")
    calls.clear()
    # A expects B's bytes at the path but C is there: a conflict, C untouched.
    r = client.post(f"/api/images/{a}/restore")
    assert r.status_code == 409
    assert (tmp_path / "a.jpg").read_bytes() == b"CCCCC"
    # B first swaps C out, then A swaps B out (B's bytes match A's link).
    assert client.post(f"/api/images/{b}/restore").status_code == 200
    assert (tmp_path / "a.jpg").read_bytes() == b"BBBB"
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert (tmp_path / "a.jpg").read_bytes() == b"AAA"
    assert calls == [("image", 4, 5), ("image", 3, 4)]


def test_restore_all_mixed_outcomes(client, lib, calls, tmp_path):
    swap = _quarantined(client, lib, "swap.jpg", 100)
    lib.add("swap.jpg", 60)
    lib.link(swap, "swap.jpg")
    plain = _quarantined(client, lib, "plain.jpg", 50)
    blocked = _quarantined(client, lib, "blocked.jpg", 70)
    (tmp_path / "blocked.jpg").write_bytes(b"unrelated")
    changed = _quarantined(client, lib, "changed.jpg", 20)
    lib.add("changed.jpg", 10)
    lib.link(changed, "changed.jpg")
    (tmp_path / "changed.jpg").write_bytes(b"edited")
    calls.clear()
    r = client.post("/api/images/restore-bulk", json={"ids": [swap, plain, blocked, changed]})
    assert r.status_code == 200
    assert r.json() == {"restored": 2, "skipped": 2}
    assert calls == [("image", 100, 60), ("image", 50, None)]
    assert (tmp_path / "swap.jpg").read_bytes() == b"x" * 100
    assert (tmp_path / "blocked.jpg").read_bytes() == b"unrelated"
    assert (tmp_path / "changed.jpg").read_bytes() == b"edited"


def test_live_photo_pair_swaps_with_its_clip(client, lib, exif, calls, tmp_path):
    exif["IMG_1.HEIC"] = exif["IMG_1.MOV"] = "ID"
    heic = lib.add("IMG_1.HEIC", 10)
    (tmp_path / "IMG_1.MOV").write_bytes(b"m" * 100)
    assert client.post(f"/api/images/{heic}/quarantine").status_code == 200
    lib.add("IMG_1.jpg", 4)  # the Remove the motion result: renamed stem, no clip
    lib.link(heic, "IMG_1.jpg")
    calls.clear()
    assert client.post(f"/api/images/{heic}/restore").status_code == 200
    assert sorted(os.listdir(tmp_path)) == ["IMG_1.HEIC", "IMG_1.MOV", "_quarantine", "thumbs"]
    assert calls == [("image", 110, 4)]


def test_clip_destination_taken_is_a_conflict_and_keeps_the_result(
    client, lib, exif, calls, tmp_path
):
    exif["IMG_1.HEIC"] = exif["IMG_1.MOV"] = "ID"
    heic = lib.add("IMG_1.HEIC", 10)
    (tmp_path / "IMG_1.MOV").write_bytes(b"m" * 100)
    client.post(f"/api/images/{heic}/quarantine")
    lib.add("IMG_1.jpg", 4)
    lib.link(heic, "IMG_1.jpg")
    (tmp_path / "IMG_1.MOV").write_bytes(b"other")  # a clip now sits beside the result
    r = client.post(f"/api/images/{heic}/restore")
    assert r.status_code == 409
    assert (tmp_path / "IMG_1.jpg").exists()
    assert (tmp_path / "_quarantine" / "IMG_1.HEIC").exists()
    assert client.post("/api/images/restore-bulk", json={"ids": [heic]}).json() == {
        "restored": 0,
        "skipped": 1,
    }


def test_failed_swap_keeps_the_result(client, lib, engine, tmp_path, monkeypatch):
    a = _quarantined(client, lib, "a.jpg", 100)
    lib.add("a.jpg", 40)
    lib.link(a, "a.jpg")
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
    assert lib.get(a)[2] is not None
    assert not [n for n in os.listdir(tmp_path) if n.endswith(".restoring")]
