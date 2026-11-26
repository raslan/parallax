"""Observatory waveform peaks: the folding math, the ffmpeg decode (real ffmpeg on a generated WAV),
the job, and the route's 202 / 200 / flat-line / 404 behaviour. Private databases only."""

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


def _pcm(values):
    return struct.pack(f"<{len(values)}h", *values)


# --- folding math (no ffmpeg) -----------------------------------------------------------------


def test_fold_is_exactly_buckets_long_and_normalised():
    data = _pcm([100, -400, 50, 200] * 5000)
    out = op.fold_pcm([data], 1024)
    assert len(out) == 1024 and max(out) == 255


def test_fold_silence_is_all_zero():
    assert op.fold_pcm([_pcm([0] * 10000)], 1024) == bytes(1024)


def test_fold_short_input_still_fills_every_bucket():
    out = op.fold_pcm([_pcm([5, -10, 3])], 1024)
    assert len(out) == 1024 and max(out) == 255


def test_fold_empty_input_is_a_decode_error():
    with pytest.raises(op.PeaksDecodeError):
        op.fold_pcm([b""], 1024)


def test_fold_is_independent_of_chunking():
    data = _pcm([(i * 37) % 2000 - 1000 for i in range(70001)])
    whole = op.fold_pcm([data], 1024)
    odd = [data[i : i + 4097] for i in range(0, len(data), 4097)]  # splits samples mid-way
    assert op.fold_pcm(odd, 1024) == whole


def test_fold_finds_a_spike_in_the_right_place():
    values = [10] * 200000
    values[150000] = 30000
    out = op.fold_pcm([_pcm(values)], 1024)
    where = out.index(255)
    assert abs(where - 150000 / 200000 * 1024) <= 4  # slots are stretched, so give it a little room
    assert out[10] < 5


def test_folding_a_fifty_megabyte_stream_stays_small():
    block = _pcm([(i * 7919) % 20000 - 10000 for i in range(65536)])  # 128 KiB

    def stream():
        for _ in range(400):  # ~52 MB, never held at once
            yield block

    tracemalloc.start()
    try:
        out = op.fold_pcm(stream(), 1024)
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert len(out) == 1024
    assert peak < 6 * 1024 * 1024  # O(chunk + buckets), nowhere near the 52 MB input


def test_fold_honours_cancel_between_chunks():
    seen = []

    def chunks():
        for i in range(10):
            seen.append(i)
            yield _pcm([1] * 1000)

    with pytest.raises(op.PeaksCancelled):
        op.fold_pcm(chunks(), 1024, should_cancel=lambda: len(seen) >= 3)
    assert len(seen) < 10


# --- real decode ------------------------------------------------------------------------------


def test_sine_wav_gives_1024_uniform_buckets(tmp_path):
    p = tmp_path / "s.wav"
    _wav(p, seconds=3.0)
    out = op.compute_peaks(str(p))
    assert len(out) == 1024 and max(out) == 255
    assert min(out) > 240  # a steady tone: every bucket carries the same peak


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
    _wav(p, seconds=0.01)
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


# --- the job and the route --------------------------------------------------------------------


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


def _entry(c, rid, rel, kind="audio", missing=False):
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


def test_a_second_request_while_active_does_not_enqueue_again(pk):
    rid, d = _add_root(pk)
    _wav(d / "a.wav")
    _entry(pk, rid, "a.wav")
    assert _get(pk, "a.wav").status_code == 202
    assert _get(pk, "a.wav").status_code == 202
    assert len(pk.queued) == 1


def test_a_decode_failure_stores_a_marker_and_is_not_retried(pk, monkeypatch):
    rid, d = _add_root(pk)
    (d / "bad.mp3").write_bytes(b"not audio at all" * 40)
    _entry(pk, rid, "bad.mp3")
    assert _get(pk, "bad.mp3").status_code == 202
    _run_queued(pk)

    row = pk.db.get(ObsPeaks, (rid, "bad.mp3"))
    assert row.failed is True and row.buckets is None

    calls = []
    monkeypatch.setattr(pj, "compute_peaks", lambda *a, **k: calls.append(a))
    for _ in range(2):
        r = _get(pk, "bad.mp3")
        assert r.status_code == 200
        assert r.headers["x-peaks-failed"] == "1"
        assert r.content == bytes(1024)
    assert calls == [] and pk.queued == []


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
    s = sessionmaker(bind=pk.engine)()
    job = s.query(Job).filter(Job.type == JobType.OBSERVATORY_PEAKS).one()
    assert job.status == JobStatus.FAILED
    s.close()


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


def test_two_roots_keep_separate_peaks(pk):
    r1, d1 = _add_root(pk, "one")
    r2, d2 = _add_root(pk, "two")
    _wav(d1 / "a.wav", amp=0.0)
    _wav(d2 / "a.wav", amp=0.5)
    _entry(pk, r1, "a.wav")
    _entry(pk, r2, "a.wav")
    assert _get(pk, "a.wav", r1).status_code == 202
    assert _get(pk, "a.wav", r2).status_code == 202  # not blocked by root one's active job
    _run_queued(pk)
    assert _get(pk, "a.wav", r1).content == bytes(1024)
    assert max(_get(pk, "a.wav", r2).content) == 255


def test_cancelled_job_leaves_no_row(pk, monkeypatch):
    rid, d = _add_root(pk)
    _wav(d / "a.wav", seconds=3.0)
    _entry(pk, rid, "a.wav")
    _get(pk, "a.wav")
    monkeypatch.setattr(pj, "should_cancel", lambda job_id: True)
    _run_queued(pk)
    assert pk.db.get(ObsPeaks, (rid, "a.wav")) is None
    s = sessionmaker(bind=pk.engine)()
    job = s.query(Job).filter(Job.type == JobType.OBSERVATORY_PEAKS).one()
    assert job.status == JobStatus.CANCELLED
    s.close()
    assert _get(pk, "a.wav").status_code == 202  # not marked failed: a later ask recomputes


def test_job_settings_carry_root_and_path(pk):
    rid, d = _add_root(pk)
    _wav(d / "a.wav")
    _entry(pk, rid, "a.wav")
    _get(pk, "a.wav")
    s = sessionmaker(bind=pk.engine)()
    job = s.query(Job).filter(Job.type == JobType.OBSERVATORY_PEAKS).one()
    assert json.loads(job.settings) == {"root_id": rid, "rel_path": "a.wav"}
    s.close()


def test_the_decode_is_capped_at_two_at_once(pk, monkeypatch):
    rid, d = _add_root(pk)
    for n in "abcd":
        _wav(d / f"{n}.wav", seconds=0.2)
        _entry(pk, rid, f"{n}.wav")
        _get(pk, f"{n}.wav")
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
