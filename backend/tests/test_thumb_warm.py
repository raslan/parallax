import os

import pytest
from PIL import Image

from app.models.file import File
from app.models.image import ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services import measurements, scanner, thumb_warm, thumbs


def _photo(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.new("RGB", (40, 20), (1, 2, 3)).save(path, "JPEG")
    return str(path)


@pytest.fixture
def images(fs_db, tmp_path):
    db = fs_db()
    lib = ImageLibrary(name="p", path=str(tmp_path / "pics"))
    db.add(lib)
    db.commit()
    rows = []
    for rel in ("a/1.jpg", "a/2.jpg", "b/3.jpg"):
        path = _photo(tmp_path / "pics" / rel)
        row = ImageFile(
            library_id=lib.id, path=path, filename=os.path.basename(path), extension="jpg", size=1
        )
        db.add(row)
        rows.append(row)
    broken = ImageFile(
        library_id=lib.id,
        path=str(tmp_path / "pics/x.jpg"),
        filename="x.jpg",
        extension="jpg",
        size=1,
        status=ImageStatus.FAILED,
    )
    db.add(broken)
    db.commit()
    ids = [r.id for r in rows]
    lib_id = lib.id
    db.close()
    return lib_id, ids, tmp_path / "pics"


def _jobs(factory):
    db = factory()
    try:
        return db.query(Job).filter(Job.type == JobType.THUMBNAIL_WARM).all()
    finally:
        db.close()


def test_warm_makes_only_the_missing_thumbnails_as_a_tracked_job(fs_db, images):
    lib_id, ids, _ = images

    thumb_warm.warm("image", lib_id)

    assert thumbs.present("image") == set(ids)
    (job,) = _jobs(fs_db)
    assert (job.status, job.total_files, job.processed_files) == (JobStatus.COMPLETED, 3, 3)


def test_warm_makes_no_job_when_nothing_is_missing(fs_db, images):
    lib_id, ids, _ = images
    thumb_warm.warm("image", lib_id)
    before = len(_jobs(fs_db))

    thumb_warm.warm("image", lib_id)

    assert len(_jobs(fs_db)) == before


def test_warm_stays_in_a_folder_scope(fs_db, images):
    lib_id, ids, root = images

    thumb_warm.warm("image", lib_id, (str(root / "a"), True))

    assert thumbs.present("image") == set(ids[:2])


def test_a_given_job_is_run_even_when_nothing_is_missing(fs_db, images):
    lib_id, _, _ = images
    thumb_warm.warm("image", lib_id)
    db = fs_db()
    job = Job(type=JobType.THUMBNAIL_WARM, status=JobStatus.PENDING, library_id=lib_id)
    db.add(job)
    db.commit()
    job_id = job.id
    db.close()

    thumb_warm.warm("image", lib_id, None, job_id)

    db = fs_db()
    assert db.get(Job, job_id).status == JobStatus.COMPLETED
    db.close()


def test_video_warm_uses_a_frame_of_each_file(fs_db, tmp_path, monkeypatch):
    db = fs_db()
    lib = Library(name="v", path=str(tmp_path))
    db.add(lib)
    db.commit()
    f = File(library_id=lib.id, path=str(tmp_path / "a.mp4"), filename="a.mp4", extension="mp4")
    db.add(f)
    db.commit()
    file_id, lib_id = f.id, lib.id
    db.close()
    (tmp_path / "a.mp4").write_bytes(b"x")

    def frame(src, out, duration=None, width=320):
        Image.new("RGB", (width, width // 2)).save(out, "JPEG")
        return True

    monkeypatch.setattr(scanner, "grab_frame", frame)

    thumb_warm.warm("video", lib_id)

    assert thumbs.present("video") == {file_id}


def test_forgetting_thumbnails_deletes_the_files_of_the_scope_only(fs_db, images):
    lib_id, ids, root = images
    thumb_warm.warm("image", lib_id)
    db = fs_db()

    count = measurements.clear_measurement(
        db, "image", lib_id, "thumbnails", (str(root / "b"), True)
    )
    db.close()

    assert count == 1
    assert thumbs.present("image") == set(ids[:2])


def test_the_routes_queue_a_tracked_warm_job_and_refuse_a_second(lib_env, tmp_path):
    root = tmp_path / "m"
    root.mkdir()
    with lib_env.Session() as s:
        lib = Library(name="M", path=str(root))
        s.add(lib)
        s.commit()
        lib_id = lib.id

    first = lib_env.client.post(f"/api/libraries/{lib_id}/warm-thumbnails")

    assert first.status_code == 202 and first.json()["job_id"]
    assert lib_env.enqueued[-1][1] == "warm"
    assert lib_env.client.post(f"/api/libraries/{lib_id}/warm-thumbnails").status_code == 409
    assert lib_env.client.post("/api/libraries/999/warm-thumbnails").status_code == 404
    assert lib_env.client.post("/api/images/warm-thumbnails").status_code == 422
    assert lib_env.client.post("/api/images/warm-thumbnails?library_id=999").status_code == 404


def test_a_file_that_just_failed_is_not_tried_again_until_forgotten(fs_db, images):
    lib_id, ids, _ = images
    marker = thumbs.path_of("image", ids[0]) + ".failed"
    os.makedirs(os.path.dirname(marker), exist_ok=True)
    open(marker, "wb").close()

    thumb_warm.warm("image", lib_id)

    assert thumbs.present("image") == set(ids[1:])
    thumbs.drop("image", ids[0])
    thumb_warm.warm("image", lib_id)
    assert thumbs.present("image") == set(ids)


def test_a_row_forgotten_during_the_run_leaves_no_thumbnail(fs_db, images, monkeypatch):
    lib_id, ids, root = images
    gone = _photo(root / "gone.jpg")
    real = thumb_warm._missing
    monkeypatch.setattr(thumb_warm, "_missing", lambda *a: [*real(*a), (9999, gone)])

    thumb_warm.warm("image", lib_id)

    assert thumbs.present("image") == set(ids)
