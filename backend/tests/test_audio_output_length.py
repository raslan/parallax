import subprocess

import pytest

from app.services import audio_compressor as ac
from app.services import audio_toolbox as at
from tests.audio_samples import needs_ffmpeg, stated_length, tone

pytestmark = [pytest.mark.media, needs_ffmpeg]


@pytest.fixture(autouse=True)
def db(fs_db, monkeypatch):
    monkeypatch.setattr(ac, "SessionLocal", fs_db)
    monkeypatch.setattr(at, "SessionLocal", fs_db)
    return fs_db


def test_compress_keeps_the_original_when_the_new_file_is_cut_short(tmp_path, monkeypatch):
    src = tone(tmp_path / "take.mp3", 10)
    before = (tmp_path / "take.mp3").read_bytes()
    build = ac._build_audio_cmd
    monkeypatch.setattr(
        ac, "_build_audio_cmd", lambda *a: [*build(*a)[:-1], "-t", "3", build(*a)[-1]]
    )

    ok, error = ac._compress_one(src, "libopus", ".opus", 48, 1, keep_original=False)

    assert not ok
    assert "original was left untouched" in error
    assert (tmp_path / "take.mp3").read_bytes() == before
    assert [p.name for p in tmp_path.glob("*take*")] == ["take.mp3"]
    assert not list(tmp_path.glob(".compressing*"))


def _samples(path, *window) -> bytes:
    out = subprocess.run(
        ["ffmpeg", "-v", "error", *window, "-i", str(path), "-f", "s16le", "pipe:1"],
        capture_output=True,
        check=True,
    )
    return out.stdout


def test_a_trimmed_flac_states_its_new_length_and_loses_no_quality(tmp_path):
    src = tone(tmp_path / "take.flac", 10)
    wanted = _samples(src, "-ss", "2", "-t", "5")

    ok, error = at._toolbox_fix_one(src, {"trim_start": 2, "trim_end": 3}, False, 1)

    assert ok, error
    assert stated_length(src) == pytest.approx(5, abs=0.1)
    assert _samples(src) == wanted
