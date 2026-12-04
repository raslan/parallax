"""A job whose output has another name than its source (a changed container) never overwrites a
file that already has that name: the file is refused and everything stays as it was.

Real ffmpeg on generated media."""

import pytest

from app.models.audio_file import AudioFile  # noqa: F401 - its table, for `fs_db`
from app.models.file import File  # noqa: F401
from app.services import audio_compressor, compressor, file_props, toolbox
from tests.audio_samples import ffmpeg, needs_ffmpeg

pytestmark = needs_ffmpeg


@pytest.fixture(autouse=True)
def sessions(fs_db, monkeypatch):
    for module in (compressor, toolbox, audio_compressor):
        monkeypatch.setattr(module, "SessionLocal", fs_db)


def _compress(src, keep):
    ok, error, *_ = compressor._compress_one(
        src, "h264", 30, "ultrafast", 1, keep_original=keep, encoder="libx264"
    )
    return ok, error


def _rotate(src, keep):
    ok, error, *_ = toolbox._toolbox_fix_one(
        src, {"rotate_deg": 90, "force_cpu": True}, 1, keep_original=keep, force_cpu=True
    )
    return ok, error


def _audio_compress(src, keep):
    return audio_compressor._compress_one(src, "libmp3lame", ".mp3", 96, 1, keep_original=keep)


CASES = [
    ("a.webm", "a.mkv", _compress),
    ("a.webm", "a.mkv", _rotate),
    ("a.flac", "a.mp3", _audio_compress),
]
IDS = ["compress", "toolbox-remux", "audio-compress"]


def _source(path) -> str:
    if path.suffix == ".flac":
        ffmpeg("-f", "lavfi", "-i", "sine=d=2", path)
    else:
        ffmpeg(
            "-f", "lavfi", "-i", "testsrc=s=64x64:r=10:d=2", "-f", "lavfi", "-i", "sine=d=2",
            "-shortest", path,
        )  # fmt: skip
    return str(path)


def _files(folder) -> dict[str, bytes]:
    return {str(p.relative_to(folder)): p.read_bytes() for p in folder.rglob("*") if p.is_file()}


@pytest.mark.parametrize("keep", [True, False], ids=["keep", "delete"])
@pytest.mark.parametrize("name,taken,job", CASES, ids=IDS)
def test_an_existing_file_of_the_output_name_is_left_alone(tmp_path, name, taken, job, keep):
    folder = tmp_path / "media"
    folder.mkdir()
    src = _source(folder / name)
    (folder / taken).write_bytes(b"somebody else's file")
    before = _files(folder)

    ok, error = job(src, keep)

    assert not ok
    assert error == f"{taken} already exists, so nothing was changed"
    assert _files(folder) == before


@pytest.mark.parametrize("name,taken,job", CASES, ids=IDS)
def test_a_name_taken_while_encoding_is_not_overwritten(tmp_path, monkeypatch, name, taken, job):
    folder = tmp_path / "media"
    folder.mkdir()
    src = _source(folder / name)
    original = (folder / name).read_bytes()
    real = file_props.copy_props

    def arrives_late(source, tmp):  # runs after the encode, before the swap
        real(source, tmp)
        (folder / taken).write_bytes(b"arrived meanwhile")

    monkeypatch.setattr(file_props, "copy_props", arrives_late)

    ok, error = job(src, True)

    assert not ok and "already exists" in error
    assert _files(folder) == {name: original, taken: b"arrived meanwhile"}


@pytest.mark.parametrize("name,taken,job", CASES, ids=IDS)
def test_a_free_output_name_still_works(tmp_path, name, taken, job):
    folder = tmp_path / "media"
    folder.mkdir()

    ok, error = job(_source(folder / name), True)

    assert ok, error
    assert sorted(_files(folder)) == sorted([taken, f"_originals/{name}"])
