import json
import os

import pytest
from sqlalchemy.orm import Session

from app.models.file import File
from app.models.job import Job, JobLog, JobStatus, JobType
from app.models.library import Library
from app.models.settings import Setting, set_setting
from app.models.stats import StatEvent
from app.services import audio_tracks_job as runner
from app.services import compressor, folder_busy, organize_files, stats, stream_cache
from app.services.audio_tracks import (
    TrackChangeError,
    TracksChanged,
    apply_change,
    probe_tracks,
)
from app.services.common import file_version, request_cancel
from tests.test_audio_tracks import _defaults, _ffmpeg, _languages

AC = "/api/audio-controls"


def _seen(*languages):
    return [{"language": language, "title": None} for language in languages]


def _change(path, **over):
    base = {
        "path": str(path),
        "version": file_version(os.stat(path)) if os.path.exists(path) else "",
        "expect": _seen("jpn", "eng"),
        "remove": [],
        "combine": [],
        "default": 1,
        "languages": {},
    }
    return {**base, **over}


def _job(factory, changes):
    with factory() as db:
        settings = {"changes": changes, "video_paths": [c["path"] for c in changes]}
        job = Job(type=JobType.AUDIO_TRACKS, settings=json.dumps(settings))
        db.add(job)
        db.commit()
        return job.id


def _read(factory, job_id):
    with factory() as db:
        job = db.get(Job, job_id)
        logs = [r.message for r in db.query(JobLog).filter(JobLog.job_id == job_id)]
        return job, json.loads(job.settings), logs


def _files(tmp_path, *names):
    paths = []
    for name in names:
        path = tmp_path / name
        path.write_bytes(b"x")
        paths.append(str(path))
    return paths


@pytest.fixture
def db_factory(fs_db, monkeypatch):
    monkeypatch.setattr(runner, "SessionLocal", fs_db)
    monkeypatch.setattr(compressor, "SessionLocal", fs_db)
    return fs_db


def _fake(monkeypatch, outcome=lambda path, job_id: None):
    calls = []

    def apply(path, change, *, job_id, progress, note):
        calls.append((path, change))
        note("warning", "a note")
        progress(0.5)
        outcome(path, job_id)

    monkeypatch.setattr(runner, "apply_change", apply)
    return calls


def test_a_change_reaches_the_engine_as_sent(db_factory, tmp_path, monkeypatch):
    (a,) = _files(tmp_path, "a.mkv")
    calls = _fake(monkeypatch)
    change = _change(a, expect=_seen("jpn", "eng", "kor"), remove=[2], languages={"0": "fre"})
    job_id = _job(db_factory, [change])

    runner.run_audio_tracks_job(job_id)

    ((path, got),) = calls
    assert path == a
    assert got.expect == (("jpn", None), ("eng", None), ("kor", None))
    assert got.remove == frozenset({2})
    assert got.combine == () and got.default == 1 and got.languages == {0: "fre"}
    job, data, logs = _read(db_factory, job_id)
    assert "a.mkv: a note" in logs
    assert job.status == JobStatus.COMPLETED and job.progress == 100.0
    assert data["results"] == [{"path": a, "ok": True, "error": None}]
    assert data["video_paths"] == [a] and data["changes"] == [change]


def test_one_bad_file_fails_alone_and_is_named(db_factory, tmp_path, monkeypatch):
    a, b, c = _files(tmp_path, "a.mkv", "b.mkv", "c.mkv")

    def outcome(path, job_id):
        if path == b:
            raise TrackChangeError("The file could not be read")

    _fake(monkeypatch, outcome)
    job_id = _job(db_factory, [_change(p) for p in (a, b, c)])

    runner.run_audio_tracks_job(job_id)

    job, data, logs = _read(db_factory, job_id)
    assert job.status == JobStatus.COMPLETED and job.processed_files == 3
    assert job.error == "1 file(s) failed: b.mkv: The file could not be read"
    assert {r["path"]: r["ok"] for r in data["results"]} == {a: True, b: False, c: True}
    assert "Failed: b.mkv — The file could not be read" in logs


def test_an_unexpected_error_costs_only_its_file(db_factory, tmp_path, monkeypatch):
    a, b = _files(tmp_path, "a.mkv", "b.mkv")

    def outcome(path, job_id):
        if path == a:
            raise RuntimeError("boom")

    _fake(monkeypatch, outcome)
    job_id = _job(db_factory, [_change(a), _change(b)])

    runner.run_audio_tracks_job(job_id)

    job, data, _ = _read(db_factory, job_id)
    assert job.status == JobStatus.COMPLETED
    assert {r["path"]: r["error"] for r in data["results"]} == {a: "boom", b: None}


def test_all_failed_marks_the_job_failed(db_factory, tmp_path, monkeypatch):
    a, b = _files(tmp_path, "a.mkv", "b.mkv")

    def outcome(path, job_id):
        raise TrackChangeError("no")

    _fake(monkeypatch, outcome)
    job_id = _job(db_factory, [_change(a), _change(b)])

    runner.run_audio_tracks_job(job_id)

    job, _, _ = _read(db_factory, job_id)
    assert job.status == JobStatus.FAILED and "2 file(s) failed" in job.error


def test_cancel_between_files_keeps_finished_results(db_factory, tmp_path, monkeypatch):
    a, b, c = _files(tmp_path, "a.mkv", "b.mkv", "c.mkv")
    with db_factory() as db:
        set_setting(db, "max_concurrent_audio_transcodes", "1")
    calls = _fake(monkeypatch, lambda path, job_id: request_cancel(job_id))
    job_id = _job(db_factory, [_change(p) for p in (a, b, c)])

    runner.run_audio_tracks_job(job_id)

    job, data, _ = _read(db_factory, job_id)
    assert [path for path, _ in calls] == [a]
    assert job.status == JobStatus.CANCELLED
    assert data["results"] == [{"path": a, "ok": True, "error": None}]


def test_a_job_cancelled_before_it_starts_is_left_alone(db_factory, tmp_path, monkeypatch):
    (a,) = _files(tmp_path, "a.mkv")
    calls = _fake(monkeypatch)
    job_id = _job(db_factory, [_change(a)])
    with db_factory() as db:
        db.get(Job, job_id).status = JobStatus.CANCELLED
        db.commit()

    runner.run_audio_tracks_job(job_id)

    assert calls == []
    assert _read(db_factory, job_id)[0].status == JobStatus.CANCELLED


def test_changed_tracks_are_recorded_as_skipped(db_factory, tmp_path, monkeypatch):
    a, b = _files(tmp_path, "a.mkv", "b.mkv")

    def outcome(path, job_id):
        if path == a:
            raise TracksChanged("The file's audio tracks changed, so nothing was changed")

    _fake(monkeypatch, outcome)
    job_id = _job(db_factory, [_change(a), _change(b)])

    runner.run_audio_tracks_job(job_id)

    job, data, _ = _read(db_factory, job_id)
    skipped = next(r for r in data["results"] if r["path"] == a)
    assert skipped == {"path": a, "ok": False, "error": "skipped, tracks changed"}
    assert "a.mkv: skipped, tracks changed" in job.error


def test_files_run_side_by_side_up_to_the_audio_setting(db_factory, tmp_path, monkeypatch):
    import threading

    paths = _files(tmp_path, "a.mkv", "b.mkv")
    with db_factory() as db:
        set_setting(db, "max_concurrent_audio_transcodes", "2")
    both = threading.Barrier(2, timeout=10)
    _fake(monkeypatch, lambda path, job_id: both.wait())
    job_id = _job(db_factory, [_change(p) for p in paths])

    runner.run_audio_tracks_job(job_id)

    job, _, _ = _read(db_factory, job_id)
    assert job.status == JobStatus.COMPLETED and job.error is None


@pytest.mark.media
def test_a_library_file_at_a_changed_path_is_rescanned(db_factory, tmp_path, monkeypatch):
    a, b = _files(tmp_path, "a.mkv", "b.mkv")
    with db_factory() as db:
        lib = Library(name="L", path=str(tmp_path))
        db.add(lib)
        db.commit()
        for path in (a, b):
            db.add(File(library_id=lib.id, path=path, filename=os.path.basename(path), size=1))
        db.commit()

    def outcome(path, job_id):
        with open(path, "wb") as fh:
            fh.write(b"12345")
        if path == b:
            raise TrackChangeError("no")

    _fake(monkeypatch, outcome)
    runner.run_audio_tracks_job(_job(db_factory, [_change(a), _change(b)]))

    with db_factory() as db:
        sizes = {f.path: f.size for f in db.query(File)}
    assert sizes == {a: 5, b: 1}


def test_an_open_playback_session_of_a_changed_file_is_dropped(db_factory, tmp_path, monkeypatch):
    a, b = _files(tmp_path, "a.mkv", "b.mkv")
    monkeypatch.setattr(stream_cache, "CACHE_DIR", str(tmp_path / "cache"))
    monkeypatch.setitem(stream_cache._state, "path", a)
    monkeypatch.setitem(stream_cache._state, "sid", "0a1b2c3d")
    monkeypatch.setitem(stream_cache._state, "status", "ready")
    _fake(monkeypatch)

    runner.run_audio_tracks_job(_job(db_factory, [_change(b)]))
    assert stream_cache._state["path"] == a
    runner.run_audio_tracks_job(_job(db_factory, [_change(a)]))
    assert stream_cache._state["path"] is None and stream_cache._state["sid"] is None
    assert stream_cache._state["status"] == "idle"


def test_stats_count_only_the_changed_files(db_factory, tmp_path, monkeypatch):
    a, b = _files(tmp_path, "a.mkv", "b.mkv")
    monkeypatch.setattr(stats, "SessionLocal", db_factory)

    def outcome(path, job_id):
        if path == b:
            raise TrackChangeError("no")

    _fake(monkeypatch, outcome)
    job_id = _job(db_factory, [_change(a), _change(b)])
    runner.run_audio_tracks_job(job_id)
    stats.record_finished_job(job_id)

    with db_factory() as db:
        event = db.query(StatEvent).one()
    assert (event.kind, event.media, event.files) == ("audio_tracks", "video", 1)


def test_a_queued_job_makes_its_folder_busy(db_factory, tmp_path):
    (a,) = _files(tmp_path, "a.mkv")
    _job(db_factory, [_change(a)])
    active = Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING])
    with db_factory() as db:
        assert folder_busy.is_busy(db, [str(tmp_path)], active)


@pytest.mark.media
def test_the_job_changes_real_files(db_factory, tmp_path, monkeypatch):
    monkeypatch.setattr(runner, "apply_change", apply_change)
    a = tmp_path / "a.mkv"
    _ffmpeg(
        *["-f", "lavfi", "-i", "testsrc=d=1:s=128x72:r=10"],
        *["-f", "lavfi", "-i", "sine=d=1", "-f", "lavfi", "-i", "sine=f=800:d=1"],
        *["-map", "0", "-map", "1", "-map", "2", "-c:v", "libx264", "-c:a", "aac"],
        *["-metadata:s:a:0", "language=jpn", "-metadata:s:a:1", "language=eng"],
        a,
    )
    job_id = _job(db_factory, [_change(a)])

    runner.run_audio_tracks_job(job_id)

    job, data, _ = _read(db_factory, job_id)
    assert job.status == JobStatus.COMPLETED, data
    assert _languages(a) == ["eng", "jpn"] and _defaults(a) == [1, 0]


@pytest.mark.media
@pytest.mark.parametrize("ext", ["mkv", "mp4", "mov"])
def test_same_language_tracks_that_swapped_places_are_not_touched(db_factory, tmp_path, ext):
    path = tmp_path / f"a.{ext}"
    _ffmpeg(
        *["-f", "lavfi", "-i", "testsrc=d=1:s=128x72:r=10"],
        *["-f", "lavfi", "-i", "sine=d=1", "-f", "lavfi", "-i", "sine=f=800:d=1"],
        *["-map", "0", "-map", "1", "-map", "2", "-c:v", "libx264", "-c:a", "aac"],
        *["-metadata:s:a:0", "language=jpn", "-metadata:s:a:1", "language=jpn"],
        *["-metadata:s:a:1", "title=Commentary"],
        *["-disposition:a:0", "default", "-disposition:a:1", "0"],
        path,
    )
    # What the page holds: the details route's own reading.
    details = organize_files.get_details([str(path)])[str(path)]
    stale = [{"language": t["language"], "title": t["title"]} for t in details["audio_tracks"]]
    first = _job(db_factory, [_change(path, version=details["version"], expect=stale)])
    runner.run_audio_tracks_job(first)
    assert _read(db_factory, first)[0].status == JobStatus.COMPLETED
    assert [t.title for t in probe_tracks(str(path))] == ["Commentary", None]
    swapped = path.read_bytes()

    again = _job(db_factory, [_change(path, expect=stale, default=None, remove=[1])])
    runner.run_audio_tracks_job(again)

    assert _read(db_factory, again)[1]["results"][0]["error"] == "skipped, tracks changed"
    assert path.read_bytes() == swapped


@pytest.mark.media
@pytest.mark.parametrize("ext", ["mkv", "mp4"])
def test_untitled_tracks_that_swapped_places_are_not_touched(db_factory, tmp_path, ext):
    path = tmp_path / f"a.{ext}"
    _ffmpeg(
        *["-f", "lavfi", "-i", "testsrc=d=1:s=128x72:r=10"],
        *["-f", "lavfi", "-i", "sine=d=1", "-f", "lavfi", "-i", "sine=f=800:d=1"],
        *["-map", "0", "-map", "1", "-map", "2", "-c:v", "libx264", "-c:a", "aac"],
        *["-metadata:s:a:0", "language=jpn", "-metadata:s:a:1", "language=jpn"],
        *["-disposition:a:0", "default", "-disposition:a:1", "0"],
        path,
    )
    details = organize_files.get_details([str(path)])[str(path)]
    held = _change(path, version=details["version"], expect=_seen("jpn", "jpn"))
    first = _job(db_factory, [held])
    runner.run_audio_tracks_job(first)
    assert _read(db_factory, first)[0].status == JobStatus.COMPLETED
    swapped = path.read_bytes()

    again = _job(db_factory, [{**held, "default": None, "remove": [1]}])
    runner.run_audio_tracks_job(again)

    error = _read(db_factory, again)[1]["results"][0]["error"]
    assert error == "file changed since you opened it"
    assert path.read_bytes() == swapped


def test_a_file_changed_or_gone_after_queueing_is_not_handed_on(db_factory, tmp_path, monkeypatch):
    a, b, c = _files(tmp_path, "a.mkv", "b.mkv", "c.mkv")
    calls = _fake(monkeypatch)
    job_id = _job(db_factory, [_change(a), _change(b), _change(c)])
    with open(a, "wb") as fh:
        fh.write(b"longer")
    os.remove(c)

    runner.run_audio_tracks_job(job_id)

    assert [path for path, _ in calls] == [b]
    _, data, _ = _read(db_factory, job_id)
    assert {r["path"]: r["error"] for r in data["results"]} == {
        a: "file changed since you opened it",
        b: None,
        c: "file changed since you opened it",
    }


# The route


@pytest.fixture
def api(lib_env, engine, monkeypatch):
    from app.api import audio_controls

    queued = []
    monkeypatch.setattr(
        audio_controls, "enqueue_threadsafe", lambda job_id, fn, *args: queued.append((job_id, fn))
    )

    def reset():
        with Session(engine) as s:
            s.query(Setting).filter(Setting.key == "audio_controls_root").delete()
            s.commit()
        audio_controls._scan.invalidate()

    reset()
    root = lib_env.root / "media"
    root.mkdir()
    assert lib_env.client.put(f"{AC}/root", json={"path": str(root)}).status_code == 200
    lib_env.media = root.resolve()
    lib_env.queued = queued
    yield lib_env
    reset()


def _apply(api, files):
    return api.client.post(f"{AC}/apply", json={"files": files})


def test_apply_queues_one_job_with_duplicates_collapsed(api):
    a, b = _files(api.media, "a.mkv", "b.mp4")

    r = _apply(api, [_change(a, languages={"0": "fre"}), _change(b), _change(a, default=0)])

    assert r.status_code == 200, r.text
    job_id = r.json()["job_id"]
    assert api.queued == [(job_id, runner.run_audio_tracks_job)]
    with api.Session() as db:
        job = db.get(Job, job_id)
        data = json.loads(job.settings)
        assert (job.type, job.status, job.library_id) == ("audio_tracks", "pending", None)
        assert job.total_files == 2
    assert data["video_paths"] == [a, b]
    assert data["changes"] == [_change(a, languages={"0": "fre"}), _change(b)]


@pytest.mark.parametrize("count", [0, 2001])
def test_apply_takes_1_to_2000_files(api, count):
    assert _apply(api, [_change(api.media / "a.mkv")] * count).status_code == 422
    assert api.queued == []


def test_apply_refuses_paths_outside_the_folder_and_non_videos(api):
    (outside,) = _files(api.root, "out.mkv")
    (song,) = _files(api.media, "s.mp3")
    assert _apply(api, [_change(outside)]).status_code == 403
    assert _apply(api, [_change(song)]).status_code == 415
    assert _apply(api, [_change(api.media / "gone.mkv")]).status_code == 404
    assert api.queued == []


def _active_job(api, job_type, **fields):
    with api.Session() as db:
        db.add(Job(type=job_type, status=JobStatus.RUNNING, **fields))
        db.commit()


def test_apply_is_409_during_a_toolbox_job_on_that_library(api):
    (a,) = _files(api.media, "a.mkv")
    with api.Session() as db:
        lib = Library(name="L", path=str(api.media))
        db.add(lib)
        db.commit()
        lib_id = lib.id
    _active_job(api, JobType.TOOLBOX_FIX, library_id=lib_id)

    r = _apply(api, [_change(a)])

    assert r.status_code == 409 and "Another job" in r.json()["detail"]
    assert api.queued == []


def test_apply_is_409_while_another_track_job_holds_the_file(api):
    a, b = _files(api.media, "a.mkv", "b.mkv")
    assert _apply(api, [_change(a)]).status_code == 200
    assert _apply(api, [_change(a)]).status_code == 409
    assert _apply(api, [_change(b)]).status_code == 200


def test_apply_goes_ahead_beside_a_job_that_changes_nothing(api):
    (a,) = _files(api.media, "a.mkv")
    with api.Session() as db:
        lib = Library(name="L", path=str(api.media))
        db.add(lib)
        db.commit()
        lib_id = lib.id
    _active_job(api, JobType.DUPLICATES, library_id=lib_id)
    assert _apply(api, [_change(a)]).status_code == 200
