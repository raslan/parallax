import asyncio
import hashlib
import json
import os
import subprocess
import threading
import time
from pathlib import Path
from urllib.parse import urlencode

import pytest

from app.config import DATA_DIR
from app.main import app
from app.services import audio_sample
from app.services.audio_sample import SampleBusy, SampleError, sample_track

pytestmark = pytest.mark.media

AC = "/api/audio-controls"
_TONE = "sine=frequency=440:sample_rate=48000"
_QUIET = "anullsrc=r=48000:cl=stereo"


def _media(path, seconds, *sources, codec="aac"):
    """A video of `seconds` with one audio track per lavfi source."""
    args = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=s=64x64:r=1:d={seconds}"]
    for source in sources:
        args += ["-f", "lavfi", "-t", str(seconds), "-i", source]
    args += [a for n in range(len(sources) + 1) for a in ("-map", str(n))]
    subprocess.run([*args, "-c:v", "mpeg4", "-c:a", codec, str(path)], check=True)
    return str(path)


def _seconds(mp3: bytes) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-f", "mp3", "-show_entries", "packet=duration_time"]
        + ["-of", "json", "pipe:0"],
        input=mp3,
        capture_output=True,
        check=True,
    ).stdout
    return sum(float(p["duration_time"]) for p in json.loads(out)["packets"])


def _files(folder):
    return {str(p) for p in Path(folder).rglob("*")}


def test_a_short_clip_is_sampled_whole_and_track_by_track(tmp_path):
    path = _media(tmp_path / "v.mkv", 3, _TONE, _QUIET)
    tone, silent = sample_track(path, 0)
    assert not silent
    assert _seconds(tone) == pytest.approx(3, abs=0.2)
    assert sample_track(path, 1)[1]


def test_a_long_file_is_sampled_for_20_seconds_from_30_percent(tmp_path):
    # Sound from 30 s to 40 s only: inside the window of 27 s to 47 s, and past the first 20 s.
    gate = "volume=volume=0:enable='not(between(t,30,40))':eval=frame"
    path = _media(tmp_path / "v.mkv", 90, f"{_TONE},{gate}")
    data, silent = sample_track(path, 0)
    assert not silent
    assert _seconds(data) == pytest.approx(20, abs=0.2)


def test_a_file_just_under_a_minute_is_sampled_whole(tmp_path):
    data, _ = sample_track(_media(tmp_path / "v.mkv", 59, _TONE), 0)
    assert _seconds(data) == pytest.approx(59, abs=0.2)


def _peak(mp3: bytes) -> float:
    out = subprocess.run(
        ["ffmpeg", "-hide_banner", "-f", "mp3", "-i", "pipe:0", "-af", "volumedetect"]
        + ["-f", "null", "-"],
        input=mp3,
        capture_output=True,
        check=True,
    ).stderr.decode()
    return float(out.split("max_volume: ")[-1].split(" dB")[0])


def _only(start, end):
    """A tone heard from `start` to `end` seconds and silence around it."""
    return f"{_TONE},volume=volume=0:enable='not(between(t,{start},{end}))':eval=frame"


@pytest.mark.parametrize(
    ("source", "seconds"),
    [
        # Only the last few seconds of the track, far past the window of 45 s to 65 s.
        (_only(146, 150), 4),
        # Only before the window.
        (_only(0, 5), 20),
        # A sound a fraction of a second long.
        (_only(140, 140.05), 10),
        # One rear speaker of a surround track, late.
        (f"{_only(145, 150)},pan=5.1|BR=c0", 5),
    ],
    ids=["at-the-end", "at-the-start", "a-click", "one-rear-speaker"],
)
def test_sound_outside_the_window_is_found_and_sampled(tmp_path, source, seconds):
    data, silent = sample_track(_media(tmp_path / "v.mkv", 150, source, codec="flac"), 0)
    assert not silent
    assert _seconds(data) == pytest.approx(seconds, abs=0.3)
    assert _peak(data) > -30


@pytest.mark.parametrize("seconds", [3, 150])
def test_a_track_silent_from_end_to_end_reads_as_silent(tmp_path, seconds):
    path = _media(tmp_path / "v.mkv", seconds, _QUIET)
    assert sample_track(path, 0)[1]


def test_sound_below_the_threshold_is_silence(tmp_path):
    path = _media(tmp_path / "v.mkv", 150, f"{_TONE},volume=-50dB", codec="flac")
    assert sample_track(path, 0)[1]


def test_a_track_that_cannot_be_decoded_is_not_called_silent(tmp_path):
    path = _media(tmp_path / "v.mkv", 150, _only(100, 150))
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "packet=pos,size"]
        + ["-of", "json", path],
        capture_output=True,
        check=True,
    ).stdout
    data = bytearray(Path(path).read_bytes())
    # Silence packs into packets of a few bytes: these are the ones holding the tone.
    for packet in [p for p in json.loads(out)["packets"] if int(p["size"]) > 100][::3]:
        start, size = int(packet["pos"]) + 8, int(packet["size"]) - 8
        data[start : start + size] = hashlib.shake_256(str(start).encode()).digest(size)
    Path(path).write_bytes(data)
    with pytest.raises(SampleError):
        sample_track(path, 0)


@pytest.mark.parametrize("layout", ["5.1", "7.1"])
def test_a_surround_track_can_be_sampled(tmp_path, layout):
    source = f"{_TONE},aformat=channel_layouts={layout}"
    path = _media(tmp_path / "v.mkv", 2, source, codec="flac")
    data, silent = sample_track(path, 0)
    assert data and not silent


@pytest.mark.parametrize("layout", ["5.1", "2.1"])
def test_a_track_with_sound_only_in_the_lfe_is_heard_in_the_sample(tmp_path, layout):
    lfe = f"sine=frequency=60:sample_rate=48000,pan={layout}|LFE=4*c0"
    data, silent = sample_track(_media(tmp_path / "v.mkv", 3, lfe, codec="flac"), 0)
    assert not silent
    assert _peak(data) > -20


@pytest.fixture
def slow_ffmpeg(monkeypatch):
    """The sampling ffmpeg stands still; yields the processes started."""
    real, started = subprocess.Popen, []

    def popen(cmd, *args, **kwargs):
        if cmd[-1] != "pipe:1":
            return real(cmd, *args, **kwargs)
        started.append(real(["sleep", "30"], *args, **kwargs))
        return started[-1]

    monkeypatch.setattr(subprocess, "Popen", popen)
    yield started
    for proc in started:
        proc.kill()
        proc.wait()


def _wait_for(condition):
    for _ in range(200):
        if condition():
            return
        time.sleep(0.05)
    raise AssertionError("timed out")


def _listeners(path, count):
    """`count` requests for a sample in threads; setting the event ends them all."""
    leave, errors = threading.Event(), []

    def listen():
        try:
            sample_track(path, 0, gone=leave.is_set)
        except SampleError as e:
            errors.append(e)

    threads = [threading.Thread(target=listen) for _ in range(count)]
    for thread in threads:
        thread.start()
    return leave, threads, errors


def test_only_two_samples_are_made_at_once_and_leaving_ends_them(tmp_path, slow_ffmpeg):
    path = _media(tmp_path / "v.mkv", 1, _TONE)
    leave, threads, errors = _listeners(path, 5)
    _wait_for(lambda: len(slow_ffmpeg) == 2)
    time.sleep(0.6)
    assert len(slow_ffmpeg) == 2
    leave.set()
    for thread in threads:
        thread.join(30)
        assert not thread.is_alive()
    assert len(errors) == 5
    # Those still waiting never started one, and the two that had are dead.
    assert len(slow_ffmpeg) == 2
    assert all(proc.poll() is not None for proc in slow_ffmpeg)


def test_a_request_does_not_wait_for_a_slot_for_ever(tmp_path, slow_ffmpeg, monkeypatch):
    path = _media(tmp_path / "v.mkv", 1, _TONE)
    leave, threads, _ = _listeners(path, 2)
    try:
        _wait_for(lambda: len(slow_ffmpeg) == 2)
        monkeypatch.setattr(audio_sample, "_WAIT", 0.5)
        with pytest.raises(SampleBusy):
            sample_track(path, 0)
    finally:
        leave.set()
        for thread in threads:
            thread.join(30)


def test_a_run_past_its_time_is_killed(tmp_path, slow_ffmpeg, monkeypatch):
    monkeypatch.setattr(audio_sample, "_TIMEOUT", 0.5)
    with pytest.raises(SampleError, match="too long"):
        sample_track(_media(tmp_path / "v.mkv", 1, _TONE), 0)
    assert slow_ffmpeg[0].poll() is not None


def _get_and_leave(path, cookie):
    """The sample route asked straight through the app by a client that hangs up at once."""
    incoming = [{"type": "http.request", "body": b"", "more_body": False}]
    sent = []

    async def receive():
        return incoming.pop() if incoming else {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": f"{AC}/sample",
        "raw_path": f"{AC}/sample".encode(),
        "query_string": urlencode({"path": path, "track": 0}).encode(),
        "root_path": "",
        "headers": [(b"host", b"testserver"), (b"cookie", cookie.encode())],
        "client": ("testclient", 1),
        "server": ("testserver", 80),
    }
    asyncio.run(app(scope, receive, send))


def test_ffmpeg_is_killed_when_the_client_goes_away(client, root, slow_ffmpeg):
    path = _media(root / "v.mkv", 1, _TONE)
    cookie = f"parallax_session={client.cookies['parallax_session']}"
    began = time.monotonic()
    _get_and_leave(path, cookie)
    assert time.monotonic() - began < 10
    assert len(slow_ffmpeg) == 1 and slow_ffmpeg[0].poll() is not None


def test_no_database_connection_is_held_while_sampling(client, root, engine, monkeypatch):
    path = _media(root / "v.mkv", 1, _TONE)
    held = []

    def sample(*args, **kwargs):
        held.append(engine.pool.checkedout())
        return b"", True

    monkeypatch.setattr(audio_sample, "sample_track", sample)
    assert client.get(f"{AC}/sample", params={"path": path, "track": 0}).status_code == 200
    assert held == [0]


def test_the_route_answers_503_while_every_slot_is_taken(client, root, monkeypatch):
    path = _media(root / "v.mkv", 1, _TONE)
    monkeypatch.setattr(audio_sample, "_SLOTS", threading.BoundedSemaphore(1))
    monkeypatch.setattr(audio_sample, "_WAIT", 0.3)
    with audio_sample._SLOTS:
        r = client.get(f"{AC}/sample", params={"path": path, "track": 0})
    assert r.status_code == 503
    assert client.get(f"{AC}/sample", params={"path": path, "track": 0}).status_code == 200


@pytest.mark.parametrize("ordinal", [-1, 1, 9])
def test_a_track_the_file_does_not_have_is_refused(tmp_path, ordinal):
    path = _media(tmp_path / "v.mkv", 1, _TONE)
    with pytest.raises(SampleError):
        sample_track(path, ordinal)


def test_an_unreadable_file_is_refused(tmp_path):
    (tmp_path / "v.mp4").write_bytes(b"not a video")
    with pytest.raises(SampleError):
        sample_track(str(tmp_path / "v.mp4"), 0)


@pytest.fixture
def root(client, tmp_path):
    assert client.put(f"{AC}/root", json={"path": str(tmp_path)}).status_code == 200
    return tmp_path


def test_the_route_streams_mp3_and_says_when_it_is_silent(client, root):
    path = _media(root / "v.mkv", 3, _TONE, _QUIET)
    for track, silent in ((0, "0"), (1, "1")):
        r = client.get(f"{AC}/sample", params={"path": path, "track": track})
        assert r.status_code == 200
        assert r.headers["content-type"] == "audio/mpeg"
        assert r.headers["x-sample-silent"] == silent
        assert r.headers["cache-control"] == "no-store"
    assert client.get(f"{AC}/sample", params={"path": path, "track": 9}).status_code == 422
    assert client.get(f"{AC}/sample", params={"path": path, "track": -1}).status_code == 422


def test_sampling_leaves_no_file_behind(client, root, monkeypatch, tmp_path_factory):
    path = _media(root / "v.mkv", 3, _TONE)
    scratch = tmp_path_factory.mktemp("scratch")
    monkeypatch.setenv("TMPDIR", str(scratch))
    os.makedirs(DATA_DIR, exist_ok=True)
    before = _files(DATA_DIR), _files(root)
    assert client.get(f"{AC}/sample", params={"path": path, "track": 0}).status_code == 200
    assert (_files(DATA_DIR), _files(root)) == before
    assert _files(scratch) == set()
