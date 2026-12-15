import os

import pytest

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.image import ImageDetection, ImageFile
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services import common
from app.services.library_folders import attach_folder

AUDIO = "/api/audio-libraries"
IMAGE = "/api/image-libraries"


def _write(path, size=10):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as fh:
        fh.write(b"x" * size)
    return str(path)


def _add(env, *rows):
    s = env.Session()
    s.add_all(rows)
    for row in rows:
        if isinstance(row, AudioLibrary | ImageLibrary | Library):
            attach_folder(s, row)
    s.commit()
    ids = [r.id for r in rows]
    s.close()
    return ids


def _remove(env, model, lib_id, **params):
    """Remove a library the way the app does: through its folder."""
    s = env.Session()
    folder_id = s.get(model, lib_id).folder_id
    s.close()
    return env.client.delete(f"/api/library-folders/{folder_id}", params=params)


def _job(env, job_type, library_id, status=JobStatus.RUNNING):
    (job_id,) = _add(env, Job(type=job_type, status=status, library_id=library_id))
    return job_id


def test_audio_delete_removes_rows_stops_the_watcher_and_keeps_the_music(lib_env):
    root = lib_env.root / "music"
    track = _write(root / "a.mp3")
    backup = _write(root / "_originals" / "audio" / "a.mp3")
    (lib_id,) = _add(lib_env, AudioLibrary(name="Music", path=str(root)))
    _add(lib_env, AudioFile(library_id=lib_id, path=track, filename="a.mp3"))

    assert _remove(lib_env, AudioLibrary, lib_id).status_code == 204

    s = lib_env.Session()
    assert s.get(AudioLibrary, lib_id) is None and s.query(AudioFile).count() == 0
    s.close()
    assert lib_env.events == [("unwatch", "audio", lib_id)]
    assert os.path.exists(track) and os.path.exists(backup)

    (again,) = _add(lib_env, AudioLibrary(name="Music again", path=str(root)))
    _remove(lib_env, AudioLibrary, again, delete_leftovers=True)
    assert not os.path.exists(root / "_originals") and os.path.exists(track)


def test_audio_delete_cancels_every_audio_job_type_not_just_scan_and_compress(lib_env):
    root = lib_env.root / "music"
    root.mkdir()
    (lib_id,) = _add(lib_env, AudioLibrary(name="Music", path=str(root)))
    job_ids = [
        _job(lib_env, t, lib_id)
        for t in (JobType.AUDIO_SCAN, JobType.AUDIO_DUPLICATES, JobType.AUDIO_TOOLBOX)
    ]

    _remove(lib_env, AudioLibrary, lib_id)

    try:
        assert all(common.should_cancel(j) for j in job_ids)
        s = lib_env.Session()
        assert all(s.get(Job, j).library_id is None for j in job_ids)
        s.close()
    finally:
        for j in job_ids:
            common.clear_cancel(j)


def test_image_delete_removes_rows_detections_and_thumbnails_and_keeps_the_pictures(lib_env):
    root = lib_env.root / "pics"
    picture = _write(root / "a.png")
    backup = _write(root / "_originals" / "image" / "b.png")
    (lib_id,) = _add(lib_env, ImageLibrary(name="Pics", path=str(root)))
    (image_id,) = _add(
        lib_env,
        ImageFile(library_id=lib_id, path=picture, filename="a.png", extension="png", size=10),
    )
    _add(lib_env, ImageDetection(image_id=image_id, label="FACE_FEMALE", confidence=0.9))
    thumb = _write(lib_env.root / "image-thumbnails" / f"{image_id}.jpg")

    assert _remove(lib_env, ImageLibrary, lib_id).status_code == 204

    s = lib_env.Session()
    assert s.get(ImageLibrary, lib_id) is None
    assert s.query(ImageFile).count() == 0 and s.query(ImageDetection).count() == 0
    s.close()
    assert not os.path.exists(thumb)
    assert os.path.exists(picture) and os.path.exists(backup)
    assert lib_env.events == [("unwatch", "image", lib_id)]

    (again,) = _add(lib_env, ImageLibrary(name="Pics again", path=str(root)))
    _remove(lib_env, ImageLibrary, again, delete_leftovers=True)
    assert not os.path.exists(root / "_originals") and os.path.exists(picture)


@pytest.mark.parametrize(
    "library_model,foreign_jobs",
    [
        (AudioLibrary, [JobType.SCAN, JobType.IMAGE_SCAN]),
        (ImageLibrary, [JobType.SCAN, JobType.AUDIO_SCAN]),
    ],
)
def test_deleting_a_library_leaves_other_kinds_jobs_with_the_same_id_alone(
    lib_env, library_model, foreign_jobs
):
    root = lib_env.root / "x"
    root.mkdir()
    _add(lib_env, library_model(id=7, name="L", path=str(root)))
    foreign = [_job(lib_env, t, 7) for t in foreign_jobs]

    _remove(lib_env, library_model, 7)

    try:
        assert not any(common.should_cancel(j) for j in foreign)
        s = lib_env.Session()
        assert all(s.get(Job, j).library_id == 7 for j in foreign)
        s.close()
    finally:
        for j in foreign:
            common.clear_cancel(j)


def test_audio_scan_and_duplicates_triggers(lib_env):
    root = lib_env.root / "music"
    root.mkdir()
    (lib_id,) = _add(lib_env, AudioLibrary(name="Music", path=str(root)))

    r = lib_env.client.post(f"{AUDIO}/{lib_id}/scan")
    assert r.status_code == 202 and lib_env.enqueued[-1][1] == "scan_audio_library"
    assert lib_env.client.post(f"{AUDIO}/{lib_id}/scan").status_code == 409
    assert lib_env.client.post(f"{AUDIO}/999/scan").status_code == 404

    url = f"{AUDIO}/{lib_id}/find-duplicates"
    assert lib_env.client.post(url).status_code == 422
    _add(lib_env, AudioFile(library_id=lib_id, path=_write(root / "a.mp3"), filename="a.mp3"))
    assert lib_env.client.post(url).status_code == 202
    assert lib_env.enqueued[-1][1] == "find_audio_duplicates"
    assert lib_env.client.post(url).status_code == 409
    assert lib_env.client.post(f"{AUDIO}/999/find-duplicates").status_code == 404


def test_image_scan_trigger_records_its_options_and_refuses_a_second_scan(lib_env):
    root = lib_env.root / "pics"
    root.mkdir()
    (lib_id,) = _add(lib_env, ImageLibrary(name="Pics", path=str(root)))
    body = {"run_phash": True, "run_nudenet": False, "reset": True}

    r = lib_env.client.post(f"{IMAGE}/{lib_id}/scan", json=body)

    assert r.status_code == 202
    (job_id, fn, args) = lib_env.enqueued[-1]
    assert (fn, args) == ("scan_image_library", (lib_id, job_id, True, False, True))
    assert lib_env.client.post(f"{IMAGE}/{lib_id}/scan", json=body).status_code == 409
    assert lib_env.client.post(f"{IMAGE}/999/scan", json=body).status_code == 404


def test_audio_delete_one_file_that_cannot_be_moved_does_not_strand_the_others(
    lib_env, monkeypatch
):
    import shutil

    root = lib_env.root / "music"
    (lib_id,) = _add(lib_env, AudioLibrary(name="Music", path=str(root)))
    rows = [
        AudioFile(library_id=lib_id, path=_write(root / n), filename=n, size=10)
        for n in ("a.mp3", "b.mp3", "c.mp3")
    ]
    ids = _add(lib_env, *rows)
    real_move = shutil.move

    def flaky(src, dst):
        if src.endswith("b.mp3"):
            raise PermissionError("read-only")
        return real_move(src, dst)

    monkeypatch.setattr(shutil, "move", flaky)

    body = {"library_id": lib_id, "file_ids": ids}
    r = lib_env.client.post("/api/audio-files/delete", json=body)

    assert r.status_code == 500 and "b.mp3" in r.json()["detail"]
    assert (root / "b.mp3").exists()
    s = lib_env.Session()
    assert [f.filename for f in s.query(AudioFile)] == ["b.mp3"]
    s.close()
    assert lib_env.removals == [("audio", 2, 20)]


def test_audio_delete_never_overwrites_an_existing_backup(lib_env):
    root = lib_env.root / "music"
    (lib_id,) = _add(lib_env, AudioLibrary(name="Music", path=str(root)))
    _write(root / "_originals/audio/song.mp3", 3)
    (file_id,) = _add(
        lib_env,
        AudioFile(library_id=lib_id, path=_write(root / "song.mp3", 10), filename="song.mp3"),
    )
    _write(root / "_originals/audio/song_1.mp3", 5)

    body = {"library_id": lib_id, "file_ids": [file_id]}
    assert lib_env.client.post("/api/audio-files/delete", json=body).status_code == 204

    folder = root / "_originals/audio"
    sizes = sorted(p.stat().st_size for p in folder.iterdir() if p.name != ".plexignore")
    assert sizes == [3, 5, 10]
