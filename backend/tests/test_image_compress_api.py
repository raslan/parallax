import json
import types

import pytest
from sqlalchemy.orm import sessionmaker

from app.api import image_compress as api
from app.models.image import ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.services.image_compressor import run_image_compress_job
from app.services.live_photo import ClipInfo


@pytest.fixture(autouse=True)
def fakes(monkeypatch):
    """Replaces the queue and the Live Photo lookup; records `enqueued` calls, `clips` is the
    path -> ClipInfo table the fake lookup answers from."""
    rec = types.SimpleNamespace(enqueued=[], clips={})

    async def fake_enqueue(job_id, fn, *args):
        rec.enqueued.append((job_id, fn, args))

    monkeypatch.setattr(api, "enqueue", fake_enqueue)
    monkeypatch.setattr(
        api.live_photo,
        "find_clips",
        lambda paths: {p: rec.clips[p] for p in paths if p in rec.clips},
    )
    return rec


@pytest.fixture
def seeded(engine, tmp_path):
    db = sessionmaker(bind=engine)()
    lib = ImageLibrary(name="L", path=str(tmp_path / "lib1"))
    other = ImageLibrary(name="O", path=str(tmp_path / "lib2"))
    db.add_all([lib, other])
    db.commit()

    def add(library, name, status=ImageStatus.SCANNED):
        p = tmp_path / name
        p.write_bytes(b"x")
        row = ImageFile(
            library_id=library.id,
            path=str(p),
            filename=name,
            extension=p.suffix,
            size=1,
            status=status,
        )
        db.add(row)
        db.commit()
        return row.id, str(p)

    s = types.SimpleNamespace(lib=lib.id, other=other.id)
    s.a, s.a_path = add(lib, "a.jpg")
    s.b, s.b_path = add(lib, "b.png")
    s.gif, _ = add(lib, "c.gif")
    s.quar, _ = add(lib, "q.jpg", ImageStatus.QUARANTINED)
    s.foreign, _ = add(other, "e.jpg")
    yield s
    mine = [s.lib, s.other]  # only what this fixture and its requests created
    db.query(Job).filter(Job.library_id.in_(mine)).delete()
    db.query(ImageFile).filter(ImageFile.library_id.in_(mine)).delete()
    db.query(ImageLibrary).filter(ImageLibrary.id.in_(mine)).delete()
    db.commit()
    db.close()


def _post(client, ids, **kw):
    body = {"file_ids": ids, "format": "same", "quality": 80, **kw}
    return client.post("/api/image-compress/start", json=body)


def test_anonymous_is_401(anon_client):
    assert _post(anon_client, [1]).status_code == 401


def test_no_files_is_422(client, seeded):
    r = _post(client, [])
    assert r.status_code == 422
    assert r.json()["detail"] == "No files specified"


def test_unknown_ids_is_422(client, seeded):
    r = _post(client, [seeded.a, 999999])
    assert r.status_code == 422
    assert r.json()["detail"] == "One or more file IDs not found"


def test_different_libraries_is_422(client, seeded):
    r = _post(client, [seeded.a, seeded.foreign])
    assert r.status_code == 422
    assert r.json()["detail"] == "All files must be in the same library"


def test_everything_skipped_is_422(client, seeded, fakes):
    r = _post(client, [seeded.quar, seeded.gif])
    assert r.status_code == 422
    assert r.json()["detail"] == "None of the selected images can be compressed"
    assert fakes.enqueued == []


def test_skipped_list_and_job_row(client, seeded, engine):
    r = _post(
        client,
        [seeded.a, seeded.quar, seeded.gif, seeded.b],
        format="webp",
        quality=70,
        max_resolution=2000,
        strip_metadata=True,
        keep_original=False,
        live_photos="skip",
    )
    assert r.status_code == 200
    data = r.json()
    skipped = {s["id"]: s["reason"] for s in data["skipped"]}
    assert skipped[seeded.quar] == "image is quarantined"
    assert skipped[seeded.gif]
    assert set(skipped) == {seeded.quar, seeded.gif}

    seeded_db = sessionmaker(bind=engine)()
    try:
        job = seeded_db.get(Job, data["job_id"])
        assert job.type == JobType.IMAGE_COMPRESS
        assert job.status == JobStatus.PENDING
        assert job.library_id == seeded.lib
        assert job.total_files == 2
        settings = json.loads(job.settings)
        assert settings["format"] == "webp"
        assert settings["quality"] == 70
        assert settings["max_resolution"] == 2000
        assert settings["strip_metadata"] is True
        assert settings["keep_original"] is False
        assert settings["live_photos"] == "skip"
        assert settings["file_ids"] == [seeded.a, seeded.quar, seeded.gif, seeded.b]
        assert {s["id"] for s in settings["skipped"]} == {seeded.quar, seeded.gif}
    finally:
        seeded_db.close()


def test_enqueue_gets_runner_and_runnable_ids(client, seeded, fakes):
    r = _post(client, [seeded.a, seeded.quar, seeded.b], quality=60, max_resolution=1000)
    assert r.status_code == 200
    job_id = r.json()["job_id"]
    assert fakes.enqueued == [
        (
            job_id,
            run_image_compress_job,
            (job_id, [seeded.a, seeded.b], "same", 60, 1000, False, True, "keep_clip"),
        )
    ]


def test_two_starts_both_succeed(client, seeded):
    first = _post(client, [seeded.a])
    second = _post(client, [seeded.a])
    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["job_id"] != second.json()["job_id"]


def _live(fakes, path):
    fakes.clips[path] = ClipInfo(path="/x.mov", size=1, shared=False)


def test_keep_clip_with_strip_on_live_photo_is_422(client, seeded, fakes):
    _live(fakes, seeded.a_path)
    r = _post(client, [seeded.a, seeded.b], strip_metadata=True)
    assert r.status_code == 422
    assert "Keeping the clip" in r.json()["detail"]
    assert fakes.enqueued == []


def test_keep_clip_with_webp_on_live_photo_is_422(client, seeded, fakes):
    _live(fakes, seeded.a_path)
    r = _post(client, [seeded.a], format="webp")
    assert r.status_code == 422
    assert "Keeping the clip" in r.json()["detail"]


def test_keep_clip_with_png_on_live_photo_is_422(client, seeded, fakes):
    _live(fakes, seeded.a_path)
    assert _post(client, [seeded.a], format="png").status_code == 422


def test_keep_clip_with_a_png_source_and_same_format_is_422(client, seeded, fakes):
    _live(fakes, seeded.b_path)  # b.png stays a PNG with "same": it cannot carry the identifier
    r = _post(client, [seeded.b], format="same")
    assert r.status_code == 422
    assert "Keeping the clip" in r.json()["detail"]
    assert fakes.enqueued == []


def test_same_requests_without_live_photo_are_fine(client, seeded):
    assert _post(client, [seeded.a], strip_metadata=True).status_code == 200
    assert _post(client, [seeded.a], format="webp").status_code == 200


def test_keep_clip_with_jpeg_and_metadata_on_live_photo_is_fine(client, seeded, fakes):
    _live(fakes, seeded.a_path)
    assert _post(client, [seeded.a]).status_code == 200


def test_other_live_photo_options_allow_strip_and_webp(client, seeded, fakes):
    _live(fakes, seeded.a_path)
    for opt in ("skip", "remove_motion"):
        r = _post(client, [seeded.a], strip_metadata=True, format="webp", live_photos=opt)
        assert r.status_code == 200
