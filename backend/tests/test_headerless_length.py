"""An MP3 without a Xing header and a raw AAC stream state no length: ffprobe guesses one from the
bitrate. Both catalogues record the true length instead, once, and put right what they stored
before.

Real ffmpeg and ffprobe on generated media."""

import os
import shutil

import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.job import Job, JobStatus, JobType
from app.models.observatory import ObsEntry, ObsPeaks
from app.services import audio_scanner, fs_watcher, length_backfill, media_length
from app.services import observatory_peaks_job as peaks_job
from app.services.observatory_roots import add_root
from app.services.observatory_scanner import scan_root
from tests.audio_samples import HEADERLESS_S, headerless_mp3, needs_ffmpeg, raw_aac, tone

pytestmark = needs_ffmpeg

TRUE = pytest.approx(HEADERLESS_S, abs=0.3)
WRONG = 7.0


@pytest.fixture(scope="module")
def samples(tmp_path_factory):
    folder = tmp_path_factory.mktemp("samples")
    return {
        "a.mp3": headerless_mp3(folder / "a.mp3"),
        "b.aac": raw_aac(folder / "b.aac"),
        "c.mp3": tone(folder / "c.mp3", 4),  # a proper header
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


# ── the audio library ────────────────────────────────────────────────────────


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

    with open(media / "a.mp3", "ab") as fh:  # the file changes: it is read again
        fh.write((media / "c.mp3").read_bytes())
    _scan(fs_db, library_id)
    assert walks == ["a.mp3"]
    assert _durations(fs_db)["a.mp3"] > HEADERLESS_S + 3


def test_the_watcher_records_the_true_length(fs_db, media):
    library_id = _library(fs_db, media)
    fs_watcher._apply_audio_changes(library_id, frozenset())
    assert _durations(fs_db)["b.aac"] == TRUE


def _stale_rows(sessions, media):
    """Rows as an earlier version left them: a guessed length, never checked."""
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
    length_backfill.correct_stored_lengths(observatory=False)
    durations = _durations(fs_db)
    assert durations["a.mp3"] == TRUE and durations["b.aac"] == TRUE
    assert durations["c.mp3"] == pytest.approx(4, abs=0.1)
    assert durations["gone.mp3"] == WRONG  # not reachable: tried again at the next start
    assert sorted(walks) == ["a.mp3", "b.aac"]

    walks.clear()
    length_backfill.correct_stored_lengths(observatory=False)
    assert walks == []


# ── Observatory ──────────────────────────────────────────────────────────────


@pytest.fixture
def observatory(obs_db, media, monkeypatch):
    sessions = sessionmaker(bind=obs_db.get_bind())
    monkeypatch.setattr(length_backfill, "ObsSession", sessions)
    monkeypatch.setattr(peaks_job, "ObsSession", sessions)
    root = add_root(obs_db, os.path.realpath(media))
    return sessions, root.id


def _scan_root(sessions, root_id, **kwargs):
    with sessions() as db:
        return scan_root(root_id, db, lambda: False, **kwargs)


def _entries(sessions) -> dict:
    with sessions() as db:
        return {e.rel_path: e.duration for e in db.scalars(select(ObsEntry))}


def _age_rows(sessions, root_id):
    with sessions() as db:
        for entry in db.scalars(select(ObsEntry)):
            entry.duration, entry.length_checked = WRONG, None
            db.add(ObsPeaks(root_id=root_id, rel_path=entry.rel_path, buckets=bytes(1024)))
        db.commit()


def _peaks(sessions) -> set:
    with sessions() as db:
        return set(db.scalars(select(ObsPeaks.rel_path)))


def test_an_observatory_scan_records_true_lengths(observatory, walks):
    sessions, root_id = observatory
    _scan_root(sessions, root_id)
    assert _entries(sessions)["a.mp3"] == TRUE and _entries(sessions)["b.aac"] == TRUE
    walks.clear()
    _scan_root(sessions, root_id)
    assert walks == []


@pytest.mark.parametrize("how", ["start-up", "rescan", "refresh"])
def test_observatory_lengths_and_their_waveforms_are_put_right(observatory, walks, how):
    sessions, root_id = observatory
    _scan_root(sessions, root_id)
    _age_rows(sessions, root_id)
    walks.clear()
    if how == "start-up":
        length_backfill.correct_stored_lengths(parallax=False)
    else:
        _scan_root(sessions, root_id, refresh=how == "refresh")
    assert _entries(sessions)["a.mp3"] == TRUE and _entries(sessions)["b.aac"] == TRUE
    assert sorted(walks) == ["a.mp3", "b.aac"]
    # Waveforms drawn against a wrong length are drawn again; a plain header keeps its own
    # unless its length changed too.
    assert not {"a.mp3", "b.aac"} & _peaks(sessions)


def test_waveforms_drawn_against_a_length_that_has_since_changed_are_not_stored(observatory):
    sessions, root_id = observatory
    _scan_root(sessions, root_id)
    peaks_job._store(root_id, "a.mp3", bytes(1024), 1, 1, WRONG)
    assert _peaks(sessions) == set()
    peaks_job._store(root_id, "a.mp3", bytes(1024), 1, 1, _entries(sessions)["a.mp3"])
    assert _peaks(sessions) == {"a.mp3"}
