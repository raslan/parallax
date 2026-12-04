"""A job never overwrites an earlier backup: the oldest `_originals/` copy is the true original.

Real ffmpeg on generated media; every module's session points at a private DB (`fs_db`)."""

import pytest

from app.models.audio_file import AudioFile  # noqa: F401 - its table, for `fs_db`
from app.models.file import File  # noqa: F401
from app.services import audio_compressor, audio_toolbox, compressor, toolbox
from tests.audio_samples import ffmpeg, needs_ffmpeg

pytestmark = needs_ffmpeg


@pytest.fixture(autouse=True)
def sessions(fs_db, monkeypatch):
    for module in (compressor, toolbox, audio_compressor, audio_toolbox):
        monkeypatch.setattr(module, "SessionLocal", fs_db)
    return fs_db


def _video(path) -> str:
    ffmpeg(
        "-f", "lavfi", "-i", "testsrc=s=64x64:r=10:d=3", "-f", "lavfi", "-i", "sine=d=3",
        "-shortest", path,
    )  # fmt: skip
    return str(path)


def _audio(path) -> str:
    ffmpeg("-f", "lavfi", "-i", "sine=d=3", path)
    return str(path)


def _compress(src):
    ok, error, *_ = compressor._compress_one(
        src, "h264", 30, "ultrafast", 1, keep_original=True, encoder="libx264"
    )
    assert ok, error


def _toolbox(src):
    ok, error, *_ = toolbox._toolbox_fix_one(src, {"trim_end": 1}, 1, keep_original=True)
    assert ok, error


def _audio_compress(src):
    ok, error = audio_compressor._compress_one(src, "libmp3lame", ".mp3", 96, 1, keep_original=True)
    assert ok, error


def _audio_trim(src):
    ok, error = audio_toolbox._toolbox_fix_one(src, {"trim_end": 1}, True, 1)
    assert ok, error


@pytest.mark.parametrize(
    "name,make,first,second",
    [
        ("a.mp4", _video, _compress, _toolbox),
        ("a.mp4", _video, _toolbox, _compress),
        ("a.mp3", _audio, _audio_compress, _audio_trim),
        ("a.mp3", _audio, _audio_trim, _audio_compress),
    ],
    ids=["compress-then-trim", "trim-then-compress", "audio-compress-then-trim", "audio-trim-then"],
)
def test_a_second_job_keeps_the_first_backup(tmp_path, name, make, first, second):
    src = make(tmp_path / name)
    true_original = (tmp_path / name).read_bytes()

    first(src)
    after_first = (tmp_path / name).read_bytes()
    second(src)

    backups = {p.name: p.read_bytes() for p in (tmp_path / "_originals").iterdir()}
    assert backups.pop(name) == true_original
    assert list(backups.values()) == [after_first]
