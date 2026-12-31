import os
import shutil

import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.job import Job, JobStatus, JobType
from app.services import audio_scanner, fs_watcher, length_backfill, media_length
from tests.audio_samples import HEADERLESS_S, headerless_mp3, needs_ffmpeg, raw_aac, tone

pytestmark = [pytest.mark.media, needs_ffmpeg]

TRUE = pytest.approx(HEADERLESS_S, abs=0.3)
WRONG = 7.0


@pytest.fixture(scope="module")
def samples(tmp_path_factory):
    folder = tmp_path_factory.mktemp("samples")
    return {
        "a.mp3": headerless_mp3(folder / "a.mp3"),
        "b.aac": raw_aac(folder / "b.aac"),
        "c.mp3": tone(folder / "c.mp3", 4),
    }


@pytest.fixture
def media(tmp_path, samples):
    folder = tmp_path / "media"
    folder.mkdir()
    for name, path in samples.items():
        shutil.copy2(path, folder / name)
    return folder


@pytest.fixture
def walks(monkeypatch):
    seen = []
    real = media_length.packet_length

    def walk(path, **kwargs):
        seen.append(os.path.basename(path))
        return real(path, **kwargs)

    monkeypatch.setattr(media_length, "packet_length", walk)
    return seen


@pytest.mark.parametrize("name", ["a.mp3", "b.aac"])
def test_the_probe_records_the_true_length(media, name):
    meta = audio_scanner.probe_audio_metadata(str(media / name))
    assert meta["duration"] == TRUE
    assert meta["length_checked"] is True


def test_a_file_with_a_proper_header_is_not_walked(media, walks):
    meta = audio_scanner.probe_audio_metadata(str(media / "c.mp3"))
    assert meta["duration"] == pytest.approx(4, abs=0.1)
    assert meta["length_checked"] is True and walks == []


def test_a_walk_that_fails_leaves_the_length_unknown(media, monkeypatch):
    monkeypatch.setattr(media_length, "packet_length", lambda path, **k: None)
    meta = audio_scanner.probe_audio_metadata(str(media / "a.mp3"))
    assert meta["duration"] is None and meta["length_checked"] is False


def _library(sessions, folder) -> int:
    with sessions() as db:
        lib = AudioLibrary(name="L", path=str(folder))
        db.add(lib)
        db.commit()
        return lib.id


def _scan(sessions, library_id):
    with sessions() as db:
        job = Job(type=JobType.AUDIO_SCAN, status=JobStatus.PENDING, library_id=library_id)
        db.add(job)
        db.commit()
        job_id = job.id
    audio_scanner.scan_audio_library(library_id, job_id)


def _durations(sessions) -> dict:
    with sessions() as db:
        return {f.filename: f.duration for f in db.query(AudioFile)}


def test_a_scan_records_true_lengths_and_a_rescan_does_not_walk_again(fs_db, media, walks):
    library_id = _library(fs_db, media)
    _scan(fs_db, library_id)
    assert _durations(fs_db)["a.mp3"] == TRUE and _durations(fs_db)["b.aac"] == TRUE
    assert sorted(walks) == ["a.mp3", "b.aac"]

    walks.clear()
    _scan(fs_db, library_id)
    assert walks == [] and _durations(fs_db)["a.mp3"] == TRUE

    with open(media / "a.mp3", "ab") as fh:
        fh.write((media / "c.mp3").read_bytes())
    _scan(fs_db, library_id)
    assert walks == ["a.mp3"]
    assert _durations(fs_db)["a.mp3"] > HEADERLESS_S + 3


def test_the_watcher_records_the_true_length(fs_db, media):
    library_id = _library(fs_db, media)
    fs_watcher._apply_audio_changes(library_id, frozenset())
    assert _durations(fs_db)["b.aac"] == TRUE


def _stale_rows(sessions, media):
    library_id = _library(sessions, media)
    with sessions() as db:
        for name in ("a.mp3", "b.aac", "c.mp3", "gone.mp3"):
            path = media / name
            db.add(
                AudioFile(
                    library_id=library_id,
                    path=str(path),
                    filename=name,
                    extension=path.suffix,
                    size=path.stat().st_size if path.exists() else 1,
                    duration=WRONG,
                )
            )
        db.commit()


def test_stored_lengths_are_put_right_once(fs_db, media, walks, monkeypatch):
    monkeypatch.setattr(length_backfill, "SessionLocal", fs_db)
    _stale_rows(fs_db, media)
    length_backfill.correct_stored_lengths()
    durations = _durations(fs_db)
    assert durations["a.mp3"] == TRUE and durations["b.aac"] == TRUE
    assert durations["c.mp3"] == pytest.approx(4, abs=0.1)
    assert durations["gone.mp3"] == WRONG
    assert sorted(walks) == ["a.mp3", "b.aac"]

    walks.clear()
    length_backfill.correct_stored_lengths()
    assert walks == []


def test_a_corrected_length_drops_the_stored_waveform(fs_db, obs_db, media, walks, monkeypatch):
    from app.models.library_folder import LibraryFolder
    from app.models.observatory import ObsLibPeaks
    from app.services import observatory_data

    monkeypatch.setattr(length_backfill, "SessionLocal", fs_db)
    sessions = sessionmaker(bind=obs_db.get_bind())
    monkeypatch.setattr(observatory_data, "ObsSession", sessions)
    monkeypatch.setattr(observatory_data, "SessionLocal", fs_db)
    _stale_rows(fs_db, media)
    with fs_db() as db:
        folder = LibraryFolder(name="m", path=str(media))
        db.add(folder)
        db.commit()
        folder_id = folder.id
    with sessions() as db:
        for name in ("a.mp3", "c.mp3"):
            db.add(ObsLibPeaks(folder_id=folder_id, rel_path=name, buckets=bytes(1024)))
        db.commit()
    length_backfill.correct_stored_lengths()
    with sessions() as db:
        assert set(db.scalars(select(ObsLibPeaks.rel_path))) == set()
