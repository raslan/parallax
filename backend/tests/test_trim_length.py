"""A trim never cuts more than asked: the length comes from the file's packets at job time (never a
catalogue or header value), and the result is measured before it replaces the source.

Real ffmpeg on generated media. The header-less files reproduce the wrong lengths that once cut
most of a recording away."""

import os
import subprocess

import pytest

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.services import audio_toolbox as at
from app.services import media_length
from app.services import toolbox as tb
from tests.audio_samples import (
    HEADERLESS_S,
    ffmpeg,
    headerless_mp3,
    needs_ffmpeg,
    raw_aac,
    stated_length,
    tone,
)

pytestmark = needs_ffmpeg

GUESS = 8.0  # a catalogue value far below the truth


@pytest.fixture
def catalogue_db(fs_db, monkeypatch):
    monkeypatch.setattr(at, "SessionLocal", fs_db)
    return fs_db


def _catalogue(sessions, path, duration=GUESS, codec="mp3"):
    with sessions() as db:
        lib = AudioLibrary(name="L", path=os.path.dirname(path))
        db.add(lib)
        db.flush()
        db.add(
            AudioFile(
                library_id=lib.id,
                path=path,
                filename=os.path.basename(path),
                duration=duration,
                codec_name=codec,
                bitrate=128000,
            )
        )
        db.commit()


def _trim(src, **settings):
    return at._toolbox_fix_one(src, settings, False, 1)


def _leftovers(folder):
    return sorted(p for p in os.listdir(folder) if ".compressing" in p)


@pytest.mark.parametrize("make, codec", [(headerless_mp3, "mp3"), (raw_aac, "aac")])
def test_the_walk_reads_the_true_length_of_a_file_whose_header_does_not(tmp_path, make, codec):
    src = make(tmp_path / f"a.{codec}")
    assert abs(stated_length(src) - HEADERLESS_S) > 5  # the guess really is wrong
    assert media_length.packet_length(src) == pytest.approx(HEADERLESS_S, abs=0.3)


def test_the_walk_counts_the_last_packet_of_a_video(tmp_path):
    """Two frames a second with B-frames: the last timestamp alone is a second short."""
    src = tmp_path / "slow.mp4"
    ffmpeg("-f", "lavfi", "-i", "testsrc=d=12:s=64x64:r=2", "-c:v", "libx264", src)
    assert media_length.packet_length(str(src), video=True) == pytest.approx(12.0, abs=0.1)


def test_the_walk_returns_none_for_a_file_it_cannot_read(tmp_path):
    (tmp_path / "bad.mp3").write_bytes(b"not audio at all")
    assert media_length.packet_length(str(tmp_path / "bad.mp3")) is None


@pytest.mark.parametrize("make, name", [(headerless_mp3, "a.mp3"), (raw_aac, "a.aac")])
@pytest.mark.parametrize("start, end", [(5, 0), (0, 5), (3, 4)])
def test_a_trim_keeps_everything_that_was_not_asked_away(
    catalogue_db, tmp_path, make, name, start, end
):
    src = make(tmp_path / name)
    _catalogue(catalogue_db, src, codec=name[2:])
    ok, error = _trim(src, trim_start=start, trim_end=end)
    assert ok, error
    assert media_length.packet_length(src) == pytest.approx(HEADERLESS_S - start - end, abs=0.4)


def test_no_duration_limit_is_passed_when_nothing_is_trimmed_from_the_end():
    cmd = at._build_audio_toolbox_cmd(
        "/in.mp3",
        "/out.mp3",
        duration=100.0,
        trim_start=5.0,
        trim_end=0.0,
        channel_op=None,
        normalize=False,
        encoder="libmp3lame",
        bitrate_arg="128k",
        measured=None,
    )
    assert "-t" not in cmd
    video = tb._build_toolbox_cmd(
        "/in.mp4", "/out.mp4", 100.0, 5.0, 0.0, None, None, False, False, None
    )
    assert "-t" not in video


def test_a_trim_longer_than_the_real_file_is_refused(catalogue_db, tmp_path):
    src = tone(tmp_path / "a.mp3", 5)
    _catalogue(catalogue_db, src, duration=500.0)
    before = (tmp_path / "a.mp3").read_bytes()
    ok, error = _trim(src, trim_start=4, trim_end=3)
    assert not ok and "longer than the file" in error
    assert (tmp_path / "a.mp3").read_bytes() == before


def _short_output(monkeypatch, runner):
    """ffmpeg "succeeds" but writes far less than asked, as a wrong duration once made it."""
    real_popen = subprocess.Popen

    def popen(cmd, *args, **kwargs):
        if "-progress" in cmd:
            cmd = [*cmd[:-1], "-t", "2", cmd[-1]]
        return real_popen(cmd, *args, **kwargs)

    monkeypatch.setattr(runner.subprocess, "Popen", popen)


def test_a_short_audio_result_never_replaces_the_source(catalogue_db, tmp_path, monkeypatch):
    src = tone(tmp_path / "a.mp3", 20)
    _catalogue(catalogue_db, src, duration=20.0)
    before = (tmp_path / "a.mp3").read_bytes()
    _short_output(monkeypatch, at)
    ok, error = _trim(src, trim_start=5)
    assert not ok
    assert "2 s long instead of about 15 s" in error
    assert (tmp_path / "a.mp3").read_bytes() == before
    assert _leftovers(tmp_path) == []
    assert not (tmp_path / "_originals").exists()


def _video(tmp_path, name="v.mp4", seconds=20):
    src = tmp_path / name
    ffmpeg(
        "-f", "lavfi", "-i", f"testsrc=d={seconds}:s=64x64:r=10",
        "-f", "lavfi", "-i", f"sine=d={seconds}",
        "-c:v", "libx264", "-g", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", src,
    )  # fmt: skip
    return str(src)


@pytest.mark.parametrize("start, end", [(4.3, 0), (0, 3), (4.3, 3)])
def test_a_video_copy_trim_passes_the_check(tmp_path, start, end):
    src = _video(tmp_path)
    ok, error, final, _gpu = tb._toolbox_fix_one(
        src, {"trim_start": start, "trim_end": end}, 1, keep_original=False
    )
    assert ok, error
    # Copy mode may keep up to the keyframe tolerance more, never less than asked.
    length = media_length.packet_length(final, video=True)
    assert 20 - start - end - 0.2 <= length <= 20 - start - end + 0.8


def test_a_video_trim_ignores_a_wrong_header_length(tmp_path, monkeypatch):
    """The length used for the cut is the packets', whatever the container states."""
    src = _video(tmp_path)
    real_run = subprocess.run

    class Guess:
        stdout = f"{GUESS}\n"
        returncode = 0

    def run(cmd, *args, **kwargs):
        if cmd[0] == "ffprobe" and "format=duration" in cmd:
            return Guess()
        return real_run(cmd, *args, **kwargs)

    monkeypatch.setattr(tb.subprocess, "run", run)
    ok, error, final, _gpu = tb._toolbox_fix_one(src, {"trim_end": 3}, 1, keep_original=False)
    assert ok, error
    assert media_length.packet_length(final, video=True) == pytest.approx(17, abs=0.5)


def test_a_short_video_result_never_replaces_the_source(tmp_path, monkeypatch):
    src = _video(tmp_path)
    before = (tmp_path / "v.mp4").read_bytes()
    _short_output(monkeypatch, tb)
    ok, error, final, gpu_failed = tb._toolbox_fix_one(
        src, {"trim_start": 4.3}, 1, keep_original=True
    )
    assert not ok and final is None and not gpu_failed
    assert "instead of about 16 s" in error
    assert (tmp_path / "v.mp4").read_bytes() == before
    assert _leftovers(tmp_path) == []
    assert not (tmp_path / "_originals").exists()
