import os
import shutil
import threading

import pytest
from PIL import Image

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.image import ImageDetection, ImageFile
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.services import audio_scanner, image_scanner
from tests.media_fakes import audio_probe


def _add(factory, *rows):
    s = factory()
    s.add_all(rows)
    s.commit()
    ids = [r.id for r in rows]
    s.close()
    return ids


def _job(factory, job_type, library_id):
    (job_id,) = _add(factory, Job(type=job_type, status=JobStatus.PENDING, library_id=library_id))
    return job_id


def _job_state(factory, job_id):
    s = factory()
    try:
        job = s.get(Job, job_id)
        return job.status, job.error
    finally:
        s.close()


@pytest.fixture
def no_followup(monkeypatch):
    import app.queue

    calls = []
    monkeypatch.setattr(app.queue, "enqueue_threadsafe", lambda *a: calls.append(a))
    return calls


@pytest.fixture
def no_nudenet(monkeypatch):
    from app.services import image_analyzer

    monkeypatch.setattr(
        image_analyzer,
        "run_nudenet_batch_arrays",
        lambda arrays, model_id="320n": [[] for _ in arrays],
    )
    monkeypatch.setattr(image_analyzer, "release_sessions", lambda: None)


def _png(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.new("RGB", (32, 24), (10, 20, 30)).save(path)
    return str(path)


def _image_row(library_id, path):
    return ImageFile(
        library_id=library_id,
        path=str(path),
        filename=os.path.basename(path),
        extension="png",
        size=1,
    )


def test_an_audio_scan_of_a_vanished_folder_fails_and_keeps_every_row(
    fs_db, audio_probes, no_followup, tmp_path
):
    root = tmp_path / "music"
    track = root / "a.mp3"
    os.makedirs(root)
    track.write_bytes(b"x")
    audio_probes[str(track)] = audio_probe()
    (lib_id,) = _add(fs_db, AudioLibrary(name="Music", path=str(root)))
    _add(fs_db, AudioFile(library_id=lib_id, path=str(track), filename="a.mp3"))
    shutil.rmtree(root)
    job_id = _job(fs_db, JobType.AUDIO_SCAN, lib_id)

    audio_scanner.scan_audio_library(lib_id, job_id)

    status, error = _job_state(fs_db, job_id)
    assert status == JobStatus.FAILED and "folder not found" in error.lower()
    s = fs_db()
    assert s.query(AudioFile).count() == 1
    s.close()


def test_an_image_scan_of_a_vanished_folder_fails_and_a_reset_does_not_wipe_the_rows(
    fs_db, no_followup, no_nudenet, tmp_path
):
    root = tmp_path / "pics"
    (lib_id,) = _add(fs_db, ImageLibrary(name="Pics", path=str(root)))
    _add(fs_db, _image_row(lib_id, root / "a.png"))
    job_id = _job(fs_db, JobType.IMAGE_SCAN, lib_id)

    image_scanner.scan_image_library(lib_id, job_id, run_phash=False, run_nudenet=False, reset=True)

    status, error = _job_state(fs_db, job_id)
    assert status == JobStatus.FAILED and "folder not found" in error.lower()
    s = fs_db()
    assert s.query(ImageFile).count() == 1
    s.close()


def test_a_reset_scan_of_a_library_with_detections_rebuilds_it(
    fs_db, no_followup, no_nudenet, tmp_path
):
    root = tmp_path / "pics"
    paths = [_png(root / f"{i}.png") for i in range(2)]
    (lib_id,) = _add(fs_db, ImageLibrary(name="Pics", path=str(root)))
    image_ids = _add(fs_db, *[_image_row(lib_id, p) for p in paths])
    _add(
        fs_db, *[ImageDetection(image_id=i, label="FACE_FEMALE", confidence=0.9) for i in image_ids]
    )
    job_id = _job(fs_db, JobType.IMAGE_SCAN, lib_id)

    image_scanner.scan_image_library(lib_id, job_id, run_phash=False, run_nudenet=False, reset=True)

    status, error = _job_state(fs_db, job_id)
    assert status == JobStatus.COMPLETED, error
    s = fs_db()
    assert sorted(r.path for r in s.query(ImageFile)) == sorted(paths)
    assert s.query(ImageDetection).count() == 0
    s.close()


def test_an_audio_rescan_probes_only_what_changed_and_prunes_hidden_folders(
    fs_db, audio_probes, no_followup, monkeypatch, tmp_path
):
    root = tmp_path / "music"
    same, edited, hidden = (
        root / "same.mp3",
        root / "edited.mp3",
        root / ".trash" / "gone.mp3",
    )
    for p in (same, edited, hidden):
        os.makedirs(p.parent, exist_ok=True)
        p.write_bytes(b"x" * 10)
        audio_probes[str(p)] = audio_probe(size=10)
    (lib_id,) = _add(fs_db, AudioLibrary(name="Music", path=str(root)))
    s = fs_db()
    s.add(AudioFile(library_id=lib_id, path=str(hidden), filename="gone.mp3"))
    s.commit()
    s.close()
    audio_scanner.scan_audio_library(lib_id, _job(fs_db, JobType.AUDIO_SCAN, lib_id))
    edited.write_bytes(b"y" * 30)
    probed = []
    real = audio_scanner.probe_audio_metadata_guarded
    monkeypatch.setattr(
        audio_scanner,
        "probe_audio_metadata_guarded",
        lambda p, known=None: probed.append(p) or real(p, known),
    )

    audio_scanner.scan_audio_library(lib_id, _job(fs_db, JobType.AUDIO_SCAN, lib_id))

    s = fs_db()
    assert sorted(r.path for r in s.query(AudioFile)) == sorted([str(same), str(edited)])
    s.close()
    assert probed == [str(edited)]


def test_the_image_walk_and_the_folder_count_skip_hidden_folders(tmp_path):
    from app.services.library_folders import count_media

    _png(tmp_path / "a.png")
    _png(tmp_path / ".cache" / "b.png")
    _png(tmp_path / "x" / ".thumbs" / "c.png")

    assert image_scanner.collect_image_paths(str(tmp_path)) == [str(tmp_path / "a.png")]
    assert count_media(str(tmp_path))["image"] == 1


def test_the_watcher_ignores_hidden_folders_below_its_root_only(tmp_path):
    from app.services import fs_watcher

    root = tmp_path / ".mounted" / "lib"
    handler = fs_watcher._Handler(1, "video", str(root))

    assert handler._is_relevant(str(root / "a.mp4"))
    assert not handler._is_relevant(str(root / ".cache" / "a.mp4"))


def test_a_full_audio_rescan_probes_every_file_again(
    fs_db, audio_probes, no_followup, monkeypatch, tmp_path
):
    root = tmp_path / "music"
    os.makedirs(root)
    tracks = [root / "a.mp3", root / "b.mp3"]
    for p in tracks:
        p.write_bytes(b"x" * 10)
        audio_probes[str(p)] = audio_probe(size=10)
    (lib_id,) = _add(fs_db, AudioLibrary(name="Music", path=str(root)))
    audio_scanner.scan_audio_library(lib_id, _job(fs_db, JobType.AUDIO_SCAN, lib_id))
    probed = []
    real = audio_scanner.probe_audio_metadata_guarded
    monkeypatch.setattr(
        audio_scanner,
        "probe_audio_metadata_guarded",
        lambda p, known=None: probed.append(p) or real(p, known),
    )

    audio_scanner.scan_audio_library(lib_id, _job(fs_db, JobType.AUDIO_SCAN, lib_id), full=True)

    assert sorted(probed) == sorted(str(p) for p in tracks)


def test_an_image_scan_decodes_several_files_at_once(
    fs_db, no_followup, no_nudenet, monkeypatch, tmp_path
):
    root = tmp_path / "photos"
    for i in range(6):
        _png(root / f"{i}.png")
    (library_id,) = _add(fs_db, ImageLibrary(name="p", path=str(root)))
    # Each load waits for a second one to be running: a one-at-a-time scan breaks the barrier.
    together = threading.Barrier(2, timeout=5)
    real_load = image_scanner._load_image_for_scan

    def load(*args, **kwargs):
        together.wait()
        return real_load(*args, **kwargs)

    monkeypatch.setattr(image_scanner, "_load_image_for_scan", load)
    job_id = _job(fs_db, JobType.SCAN, library_id)

    image_scanner.scan_image_library(library_id, job_id)

    assert _job_state(fs_db, job_id) == (JobStatus.COMPLETED, None)
    s = fs_db()
    try:
        assert [r.status for r in s.query(ImageFile)] == ["scanned"] * 6
    finally:
        s.close()
