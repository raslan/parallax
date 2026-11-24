import pytest
from sqlalchemy.orm import sessionmaker

from app.api import images as images_api
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary


@pytest.fixture
def calls(monkeypatch):
    log: list[tuple] = []
    monkeypatch.setattr(images_api.stats, "record_removal", lambda *a: log.append(("removal", *a)))
    monkeypatch.setattr(images_api.stats, "record_restore", lambda *a: log.append(("restore", *a)))
    return log


@pytest.fixture
def image_ids(engine, tmp_path):
    Session = sessionmaker(bind=engine)
    db = Session()
    lib = ImageLibrary(name="L", path=str(tmp_path))
    db.add(lib)
    db.commit()
    ids = []
    for name in ("a.jpg", "b.jpg"):
        p = tmp_path / name
        p.write_bytes(b"x" * 10)
        row = ImageFile(library_id=lib.id, path=str(p), filename=name, extension=".jpg", size=10)
        db.add(row)
        db.commit()
        ids.append(row.id)
    db.close()
    return ids


def test_quarantine_credits_and_restore_refunds(client, image_ids, calls):
    a, b = image_ids
    assert client.post(f"/api/images/{a}/quarantine").status_code == 200
    assert client.post("/api/images/quarantine-bulk", json={"ids": [b]}).status_code == 200
    assert calls == [("removal", "image", 1, 10), ("removal", "image", 1, 10)]

    calls.clear()
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    assert client.post("/api/images/restore-bulk", json={"ids": [b]}).status_code == 200
    assert calls == [("restore", "image", 10, None), ("restore", "image", 10, None)]


def test_clip_bytes_are_credited_with_the_photo_and_refunded_exactly(
    client, image_ids, calls, monkeypatch, tmp_path
):
    from app.services import live_photo

    a, _ = image_ids
    clip = tmp_path / "a.mov"
    clip.write_bytes(b"m" * 90)
    paired = live_photo.ClipInfo(str(clip), 90, False)
    monkeypatch.setattr(live_photo, "find_clip", lambda p: paired)
    monkeypatch.setattr(live_photo, "find_clips", lambda ps: {p: paired for p in ps})

    assert client.post(f"/api/images/{a}/quarantine").status_code == 200
    quarantined_clip = tmp_path / "_quarantine" / "a.mov"
    assert quarantined_clip.exists()
    monkeypatch.setattr(
        live_photo, "find_clip", lambda p: live_photo.ClipInfo(str(quarantined_clip), 90, False)
    )
    assert client.post(f"/api/images/{a}/restore").status_code == 200
    # File count stays one per photo; bytes are photo + clip, and the refund mirrors the credit.
    assert calls == [("removal", "image", 1, 100), ("restore", "image", 100, None)]


def test_deleting_a_quarantined_image_does_not_credit_twice(client, image_ids, calls):
    a, b = image_ids
    client.post("/api/images/quarantine-bulk", json={"ids": [a, b]})
    calls.clear()
    assert client.delete(f"/api/images/{a}").status_code == 204
    client.post("/api/images/delete-bulk", json={"ids": [b]})
    assert [c for c in calls if c[0] == "removal" and c[2] > 0] == []
