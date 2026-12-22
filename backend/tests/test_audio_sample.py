import json
import os
import subprocess
from pathlib import Path

import pytest

from app.config import DATA_DIR
from app.services.audio_sample import SampleError, sample_track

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


def test_a_track_with_nothing_in_the_window_reads_as_silent(tmp_path):
    # The second track ends long before the 30% the sample starts at.
    args = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=s=64x64:r=1:d=100"]
    args += ["-f", "lavfi", "-t", "100", "-i", _TONE, "-f", "lavfi", "-t", "5", "-i", _TONE]
    path = str(tmp_path / "v.mkv")
    args += ["-map", "0", "-map", "1", "-map", "2", "-c:v", "mpeg4", "-c:a", "aac", path]
    subprocess.run(args, check=True)
    assert sample_track(path, 1)[1]


@pytest.mark.parametrize("layout", ["5.1", "7.1"])
def test_a_surround_track_can_be_sampled(tmp_path, layout):
    source = f"{_TONE},aformat=channel_layouts={layout}"
    path = _media(tmp_path / "v.mkv", 2, source, codec="flac")
    data, silent = sample_track(path, 0)
    assert data and not silent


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
