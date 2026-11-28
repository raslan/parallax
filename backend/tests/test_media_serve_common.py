"""What Organize and Observatory share when they serve media to a browser."""

import os

import pytest

from app.services import media_serve_common as msc


@pytest.mark.parametrize("name", ["a.mp3", "A.M4A", "b.m4b", "c.oga", "d.opus", "e.flac", "f.wav"])
def test_formats_browsers_play_are_native(name):
    assert msc.is_native_audio(name)


@pytest.mark.parametrize("name", ["a.wma", "b.aiff", "c.AIF", "d.alac", "e.mp4", "noext"])
def test_everything_else_needs_conversion(name):
    assert not msc.is_native_audio(name)


class _Done:
    def __init__(self, returncode):
        self.returncode = returncode


def test_convert_to_mp3_reports_success_only_for_a_non_empty_file(tmp_path, monkeypatch):
    tmp = str(tmp_path / "out.mp3")

    def fake_run(cmd, **kw):
        assert cmd[:3] == ["ffmpeg", "-v", "error"] and "libmp3lame" in cmd and cmd[-1] == tmp
        with open(tmp, "wb") as fh:
            fh.write(b"ID3")
        return _Done(0)

    monkeypatch.setattr(msc.subprocess, "run", fake_run)
    assert msc.convert_to_mp3("/m/a.wma", tmp) is True and os.path.exists(tmp)


def test_convert_to_mp3_cleans_up_after_a_failed_run(tmp_path, monkeypatch):
    tmp = str(tmp_path / "out.mp3")

    def fake_run(cmd, **kw):
        with open(tmp, "wb") as fh:
            fh.write(b"half")
        return _Done(1)

    monkeypatch.setattr(msc.subprocess, "run", fake_run)
    assert msc.convert_to_mp3("/m/a.wma", tmp) is False
    assert not os.path.exists(tmp)


def test_convert_to_mp3_survives_ffmpeg_not_starting(tmp_path, monkeypatch):
    def fake_run(cmd, **kw):
        raise FileNotFoundError("ffmpeg")

    monkeypatch.setattr(msc.subprocess, "run", fake_run)
    assert msc.convert_to_mp3("/m/a.wma", str(tmp_path / "out.mp3")) is False
