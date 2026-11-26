"""Observatory waveform peaks: the folding math, the ffmpeg decode (real ffmpeg on a generated
WAV), the folder batch job, and the route's 202 / 200 / flat-line / 404 behaviour. Private
databases only."""

import json
import math
import os
import struct
import threading
import tracemalloc
import wave

import pytest
from sqlalchemy import insert
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.models.job import Job, JobStatus, JobType
from app.models.observatory import ObsEntry, ObsPeaks
from app.observatory_db import get_obs_db
from app.services import observatory_peaks as op
from app.services import observatory_peaks_job as pj
from app.services import observatory_roots as roots
from app.services.observatory_keys import name_key

API = "/api/observatory/peaks"
BUCKETS = 1024


def _wav(path, seconds=2.0, rate=8000, amp=0.5, channels=1, freq=440.0):
    n = int(seconds * rate)
    frames = bytearray()
    for i in range(n):
        v = int(amp * 32767 * math.sin(2 * math.pi * freq * i / rate))
        frames += struct.pack("<h", v) * channels
    with wave.open(str(path), "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(bytes(frames))


def _f32(values):
    return struct.pack(f"<{len(values)}f", *values)


# --- folding math (no ffmpeg) -----------------------------------------------------------------


def test_fold_is_exactly_buckets_long_and_normalised():
    data = _f32([0.003, -0.012, 0.0015, 0.006] * 5000)
    out = op.fold_f32([data], 1024)
    assert len(out) == 1024 and max(out) == 255


def test_fold_silence_is_all_zero():
    assert op.fold_f32([_f32([0.0] * 10000)], 1024) == bytes(1024)


def test_fold_short_input_still_fills_every_bucket():
    out = op.fold_f32([_f32([0.15, -0.3, 0.09])], 1024)
    assert len(out) == 1024 and max(out) == 255


def test_fold_empty_input_is_a_decode_error():
    with pytest.raises(op.PeaksDecodeError):
        op.fold_f32([b""], 1024)


def test_fold_is_independent_of_chunking():
    data = _f32([((i * 37) % 2000 - 1000) / 2000 for i in range(70001)])
    whole = op.fold_f32([data], 1024)
    odd = [data[i : i + 4097] for i in range(0, len(data), 4097)]  # splits floats mid-way
    assert op.fold_f32(odd, 1024) == whole


def test_fold_finds_a_spike_in_the_right_place():
    values = [0.02] * 200000
    values[150000] = 1.0
    out = op.fold_f32([_f32(values)], 1024)
    where = out.index(255)
    assert abs(where - 150000 / 200000 * 1024) <= 4  # slots are stretched, so give it a little room
    assert out[10] < 10


def test_folding_a_fifty_megabyte_stream_stays_small():
    block = _f32([((i * 7919) % 20000 - 10000) / 10000 for i in range(65536)])  # 256 KiB

    def stream():
        for _ in range(200):  # ~50 MB, never held at once
            yield block

    tracemalloc.start()
    try:
        out = op.fold_f32(stream(), 1024, samples_per_bucket=100.0)
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert len(out) == 1024
    assert peak < 6 * 1024 * 1024  # O(chunk + buckets), nowhere near the 50 MB input


def test_folding_a_sixty_minute_stream_with_a_known_duration_stays_small():
    block = _f32([((i * 7919) % 20000 - 10000) / 10000 for i in range(65536)])

    def stream():
        for _ in range(60):  # ~3.9M samples, about 65 minutes at 1 kHz
            yield block

    tracemalloc.start()
    try:
        out = op.fold_f32(stream(), 1024, samples_per_bucket=3600 * 1000 / 1024)
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert len(out) == 1024
    assert peak < 4 * 1024 * 1024  # streaming: buckets plus one chunk, never the whole stream


def test_fold_honours_cancel_between_chunks():
    seen = []

    def chunks():
        for i in range(10):
            seen.append(i)
            yield _f32([0.01] * 1000)

    with pytest.raises(op.PeaksCancelled):
        op.fold_f32(chunks(), 1024, should_cancel=lambda: len(seen) >= 3)
    assert len(seen) < 10


# --- real decode: 1 kHz float32 ---------------------------------------------------------------


def test_sine_wav_gives_1024_sane_buckets(tmp_path):
    p = tmp_path / "s.wav"
    _wav(p, seconds=10.0)
    out = op.compute_peaks(str(p))
    assert len(out) == 1024 and max(out) == 255
    assert min(out) > 180  # a steady tone: every bucket carries a comparable peak


def test_decode_with_a_known_duration_uses_the_streaming_fold(tmp_path):
    p = tmp_path / "d.wav"
    _wav(p, seconds=3.0)
    out = op.compute_peaks(str(p), duration=3.0)
    assert len(out) == 1024 and max(out) == 255


def test_decode_without_a_duration_buffers_and_still_returns_1024(tmp_path):
    p = tmp_path / "u.wav"
    _wav(p, seconds=3.0)
    out = op.compute_peaks(str(p), duration=None)
    assert len(out) == 1024 and max(out) == 255


def test_stereo_and_other_rates_are_downmixed_and_resampled(tmp_path):
    p = tmp_path / "st.wav"
    _wav(p, seconds=1.5, rate=44100, channels=2)
    out = op.compute_peaks(str(p))
    assert len(out) == 1024 and max(out) == 255


def test_silent_wav_is_all_zero(tmp_path):
    p = tmp_path / "z.wav"
    _wav(p, amp=0.0)
    assert op.compute_peaks(str(p)) == bytes(1024)


def test_tiny_wav_still_returns_1024_bytes(tmp_path):
    p = tmp_path / "t.wav"
    _wav(p, seconds=0.05)  # ffmpeg's 1 kHz resampler emits nothing below ~40 ms
    assert len(op.compute_peaks(str(p))) == 1024


def test_garbage_is_a_typed_decode_error(tmp_path):
    p = tmp_path / "g.mp3"
    p.write_bytes(b"this is not audio" * 50)
    with pytest.raises(op.PeaksDecodeError):
        op.compute_peaks(str(p))


def test_cancel_stops_the_decode(tmp_path):
    p = tmp_path / "c.wav"
    _wav(p, seconds=5.0)
    with pytest.raises(op.PeaksCancelled):
        op.compute_peaks(str(p), should_cancel=lambda: True)


# --- the folder batch job and the route --------------------------------------------------------


@pytest.fixture
def pk(client, engine, obs_db, tmp_path, monkeypatch):
    Session = sessionmaker(bind=obs_db.get_bind())

    def override():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_obs_db] = override
    queued = []

    async def fake_enqueue(job_id, fn, *args):
        queued.append((job_id, fn, args))

    from app import queue as job_queue

    monkeypatch.setattr(job_queue, "enqueue", fake_enqueue)
    monkeypatch.setattr(pj, "SessionLocal", sessionmaker(bind=engine))
    monkeypatch.setattr(pj, "ObsSession", Session)
    s = sessionmaker(bind=engine)()
    s.query(Job).filter(Job.type == JobType.OBSERVATORY_PEAKS).delete()
    s.commit()
    s.close()

    base = tmp_path / "media"
    base.mkdir()
    client.queued = queued
    client.db = obs_db
    client.base = base
    client.engine = engine
    yield client
    s = sessionmaker(bind=engine)()
    s.query(Job).filter(Job.type == JobType.OBSERVATORY_PEAKS).delete()
    s.commit()
    s.close()


def _add_root(c, name="root"):
    d = c.base / name
    d.mkdir(exist_ok=True)
    return roots.add_root(c.db, str(d.resolve())).id, d


def _entry(c, rid, rel, kind="audio", missing=False, duration=None):
    folder, _, name = rel.rpartition("/")
    c.db.execute(
        insert(ObsEntry),
        [
            dict(
                root_id=rid,
                rel_path=rel,
                folder=folder,
                name=name,
                name_key=name_key(name),
                kind=kind,
                size=1,
                mtime=1.0,
                missing=missing,
                duration=duration,
            )
        ],
    )
    c.db.commit()


def _run_queued(c):
    """Run every queued job body synchronously, as a worker would."""
    while c.queued:
        _, fn, args = c.queued.pop(0)
        fn(*args)


def _get(c, path, root=None):
    params = {"path": path}
    if root is not None:
        params["root"] = root
    return c.get(API, params=params)


def _jobs(c):
    s = sessionmaker(bind=c.engine)()
    try:
        return s.query(Job).filter(Job.type == JobType.OBSERVATORY_PEAKS).all()
    finally:
        s.close()


def test_first_call_is_202_then_the_stored_bytes(pk):
    rid, d = _add_root(pk)
    _wav(d / "a.wav")
    _entry(pk, rid, "a.wav")

    r = _get(pk, "a.wav")
    assert r.status_code == 202 and r.headers["retry-after"] == "2"
    assert len(pk.queued) == 1

    _run_queued(pk)
    r = _get(pk, "a.wav")
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/octet-stream"
    assert r.headers["cache-control"] == "private, max-age=3600"
    assert "x-peaks-failed" not in r.headers
    assert len(r.content) == 1024 and max(r.content) == 255
    assert len(pk.queued) == 0


def test_one_request_per_file_in_a_folder_creates_one_job(pk):
    rid, d = _add_root(pk)
    for n in "abcde":
        _wav(d / f"{n}.wav", seconds=0.5)
        _entry(pk, rid, f"{n}.wav")
    for n in "abcde":
        assert _get(pk, f"{n}.wav").status_code == 202
    jobs = _jobs(pk)
    assert len(jobs) == 1
    assert json.loads(jobs[0].settings) == {"root_id": rid, "folder": ""}


def test_the_batch_stores_every_file_and_finishes_at_100(pk):
    rid, d = _add_root(pk)
    for n in "abcde":
        _wav(d / f"{n}.wav", seconds=0.5)
        _entry(pk, rid, f"{n}.wav")
    for n in "abcde":
        _get(pk, f"{n}.wav")
    _run_queued(pk)
    for n in "abcde":
        row = pk.db.get(ObsPeaks, (rid, f"{n}.wav"))
        assert row is not None and row.failed is False and len(row.buckets) == 1024, n
    job = _jobs(pk)[0]
    assert job.status == JobStatus.COMPLETED
    assert job.progress == 100.0
    assert job.processed_files == 5 and job.total_files == 5


def test_a_second_request_while_active_does_not_enqueue_again(pk):
    rid, d = _add_root(pk)
    _wav(d / "a.wav")
    _entry(pk, rid, "a.wav")
    assert _get(pk, "a.wav").status_code == 202
    assert _get(pk, "a.wav").status_code == 202
    assert len(pk.queued) == 1


def test_twenty_requests_across_a_folder_still_make_one_job(pk):
    rid, d = _add_root(pk)
    for i in range(20):
        _wav(d / f"{i:02d}.wav", seconds=0.2)
        _entry(pk, rid, f"{i:02d}.wav")
    for i in range(20):
        assert _get(pk, f"{i:02d}.wav").status_code == 202
    assert len(_jobs(pk)) == 1


def test_a_decode_failure_marks_only_that_file_and_continues(pk):
    rid, d = _add_root(pk)
    _wav(d / "good.wav")
    (d / "bad.mp3").write_bytes(b"not audio at all" * 40)
    _entry(pk, rid, "good.wav")
    _entry(pk, rid, "bad.mp3")
    assert _get(pk, "bad.mp3").status_code == 202
    _run_queued(pk)

    bad = pk.db.get(ObsPeaks, (rid, "bad.mp3"))
    good = pk.db.get(ObsPeaks, (rid, "good.wav"))
    assert bad.failed is True and bad.buckets is None
    assert good is not None and good.failed is False and len(good.buckets) == 1024
    assert _jobs(pk)[0].status == JobStatus.COMPLETED

    # A failed marker is not retried until the file changes.
    r = _get(pk, "bad.mp3")
    assert r.status_code == 200 and r.headers["x-peaks-failed"] == "1"
    assert r.content == bytes(1024)
    assert pk.queued == []


def test_a_vanished_file_is_404_and_leaves_no_marker(pk):
    rid, d = _add_root(pk)
    _entry(pk, rid, "gone.wav")
    assert _get(pk, "gone.wav").status_code == 404
    assert pk.queued == []

    _wav(d / "a.wav")
    _entry(pk, rid, "a.wav")
    assert _get(pk, "a.wav").status_code == 202
    os.remove(d / "a.wav")
    _run_queued(pk)  # the file went away before the job ran
    assert pk.db.get(ObsPeaks, (rid, "a.wav")) is None
    assert _get(pk, "a.wav").status_code == 404
    # A folder whose only stale file vanished just has nothing to draw.
    assert _jobs(pk)[0].status == JobStatus.COMPLETED


def test_missing_flagged_and_other_kinds_are_404(pk):
    rid, d = _add_root(pk)
    _wav(d / "m.wav")
    _entry(pk, rid, "m.wav", missing=True)
    (d / "p.jpg").write_bytes(b"x")
    _entry(pk, rid, "p.jpg", kind="image")
    (d / "n.txt").write_bytes(b"x")
    _entry(pk, rid, "n.txt", kind="document")
    for rel in ("m.wav", "p.jpg", "n.txt", "unknown.wav"):
        assert _get(pk, rel).status_code == 404, rel
    assert pk.queued == []


def test_bad_path_is_400(pk):
    _add_root(pk)
    assert _get(pk, "../x.wav").status_code == 400


def test_a_changed_file_recomputes(pk):
    rid, d = _add_root(pk)
    _wav(d / "a.wav", amp=0.0)
    _entry(pk, rid, "a.wav")
    _get(pk, "a.wav")
    _run_queued(pk)
    assert _get(pk, "a.wav").content == bytes(1024)

    _wav(d / "a.wav", amp=0.8, seconds=2.5)  # new size and mtime
    r = _get(pk, "a.wav")
    assert r.status_code == 202 and len(pk.queued) == 1
    _run_queued(pk)
    r = _get(pk, "a.wav")
    assert r.status_code == 200 and max(r.content) == 255


def test_a_changed_file_clears_a_failed_marker(pk):
    rid, d = _add_root(pk)
    (d / "a.wav").write_bytes(b"junk" * 100)
    _entry(pk, rid, "a.wav")
    _get(pk, "a.wav")
    _run_queued(pk)
    assert _get(pk, "a.wav").headers["x-peaks-failed"] == "1"
    _wav(d / "a.wav")
    assert _get(pk, "a.wav").status_code == 202
    _run_queued(pk)
    r = _get(pk, "a.wav")
    assert r.status_code == 200 and "x-peaks-failed" not in r.headers


def test_a_fresh_folder_creates_no_job_and_answers_at_once(pk):
    rid, d = _add_root(pk)
    _wav(d / "a.wav")
    _entry(pk, rid, "a.wav")
    st = os.lstat(d / "a.wav")
    pk.db.add(
        ObsPeaks(
            root_id=rid,
            rel_path="a.wav",
            buckets=bytes(1024),
            failed=False,
            src_size=st.st_size,
            src_mtime_ns=st.st_mtime_ns,
        )
    )
    pk.db.commit()
    r = _get(pk, "a.wav")
    assert r.status_code == 200 and len(r.content) == 1024
    assert pk.queued == [] and _jobs(pk) == []


def test_two_roots_keep_separate_folder_jobs(pk):
    r1, d1 = _add_root(pk, "one")
    r2, d2 = _add_root(pk, "two")
    (d1 / "sub").mkdir()
    (d2 / "sub").mkdir()
    _wav(d1 / "sub" / "a.wav", amp=0.0)
    _wav(d2 / "sub" / "a.wav", amp=0.5)
    _entry(pk, r1, "sub/a.wav")
    _entry(pk, r2, "sub/a.wav")
    assert _get(pk, "sub/a.wav", r1).status_code == 202
    assert _get(pk, "sub/a.wav", r2).status_code == 202  # not blocked by root one's active job
    jobs = _jobs(pk)
    assert {json.loads(j.settings)["root_id"] for j in jobs} == {r1, r2}
    assert all(json.loads(j.settings)["folder"] == "sub" for j in jobs)
    _run_queued(pk)
    assert _get(pk, "sub/a.wav", r1).content == bytes(1024)
    assert max(_get(pk, "sub/a.wav", r2).content) == 255


def test_cancelling_mid_batch_keeps_the_finished_files(pk, monkeypatch):
    rid, d = _add_root(pk)
    for n in "abcde":
        _wav(d / f"{n}.wav", seconds=0.5)
        _entry(pk, rid, f"{n}.wav")
    _get(pk, "a.wav")

    stored = []
    real_store = pj._store

    def counting_store(*a, **k):
        real_store(*a, **k)
        stored.append(a[1])

    monkeypatch.setattr(pj, "_store", counting_store)
    monkeypatch.setattr(pj, "should_cancel", lambda job_id: len(stored) >= 2)
    _run_queued(pk)

    assert sorted(stored) == ["a.wav", "b.wav"]
    assert pk.db.get(ObsPeaks, (rid, "a.wav")) is not None
    assert pk.db.get(ObsPeaks, (rid, "b.wav")) is not None
    assert pk.db.get(ObsPeaks, (rid, "c.wav")) is None
    assert _jobs(pk)[0].status == JobStatus.CANCELLED
    assert _get(pk, "c.wav").status_code == 202  # a later ask starts a fresh batch


def test_job_settings_carry_root_and_folder(pk):
    rid, d = _add_root(pk)
    (d / "sub").mkdir()
    _wav(d / "sub" / "a.wav")
    _entry(pk, rid, "sub/a.wav")
    _get(pk, "sub/a.wav")
    job = _jobs(pk)[0]
    assert json.loads(job.settings) == {"root_id": rid, "folder": "sub"}


def test_two_batch_jobs_decode_through_the_two_slots(pk, monkeypatch):
    rid, d = _add_root(pk)
    live, high, gate = [0], [0], threading.Lock()
    real = pj.compute_peaks

    def slow(*a, **k):
        with gate:
            live[0] += 1
            high[0] = max(high[0], live[0])
        try:
            threading.Event().wait(0.05)
            return real(*a, **k)
        finally:
            with gate:
                live[0] -= 1

    monkeypatch.setattr(pj, "compute_peaks", slow)
    for folder in ("x", "y"):
        (d / folder).mkdir()
        _wav(d / folder / "a.wav", seconds=0.2)
        _entry(pk, rid, f"{folder}/a.wav")
        _get(pk, f"{folder}/a.wav")
    jobs = list(pk.queued)
    pk.queued.clear()
    threads = [threading.Thread(target=fn, args=args) for _, fn, args in jobs]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert high[0] == 2


def test_a_database_made_before_the_source_columns_gains_them(tmp_path):
    from sqlalchemy import inspect

    from app.observatory_db import SCHEMA_VERSION, init_observatory_db
    from app.services.sqlite_common import make_sqlite_engine

    e = make_sqlite_engine(str(tmp_path / "old.db"))
    with e.begin() as conn:
        conn.exec_driver_sql(
            "CREATE TABLE obs_peaks (root_id INTEGER, rel_path TEXT, buckets BLOB, failed BOOLEAN,"
            " PRIMARY KEY (root_id, rel_path))"
        )
        conn.exec_driver_sql(f"PRAGMA user_version = {SCHEMA_VERSION}")
    assert init_observatory_db(e)
    cols = {c["name"] for c in inspect(e).get_columns("obs_peaks")}
    assert {"src_size", "src_mtime_ns"} <= cols
    e.dispose()
