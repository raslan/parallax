import errno
import os
import shutil
from types import SimpleNamespace

import pytest

from app.models.audio_file import AudioFile  # noqa: F401 - its table, for `fs_db`
from app.models.file import File  # noqa: F401
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.services import (
    audio_compressor,
    audio_toolbox,
    common,
    compressor,
    file_props,
    image_replace,
    toolbox,
)
from tests.audio_samples import ffmpeg, needs_ffmpeg


@pytest.fixture(autouse=True)
def sessions(fs_db, monkeypatch):
    for module in (compressor, toolbox, audio_compressor, audio_toolbox, image_replace):
        monkeypatch.setattr(module, "SessionLocal", fs_db)


@pytest.fixture
def scratch(tmp_path, monkeypatch):
    folder = tmp_path / "scratch"
    folder.mkdir()
    monkeypatch.setattr(common, "SCRATCH_DIR", str(folder))

    def across(real):
        def rename(src, dst, *args, **kwargs):
            if os.path.dirname(src) == str(folder) != os.path.dirname(dst):
                raise OSError(errno.EXDEV, "Invalid cross-device link")
            return real(src, dst, *args, **kwargs)

        return rename

    monkeypatch.setattr(os, "rename", across(os.rename))
    monkeypatch.setattr(os, "replace", across(os.replace))
    return folder


@pytest.fixture
def full_disk(scratch, monkeypatch):
    real = shutil.copyfile

    def failing(src, dst, *args, **kwargs):
        if os.path.dirname(src) == str(scratch):
            with open(dst, "wb") as fh:
                fh.write(b"half")
            raise OSError(errno.ENOSPC, "No space left on device")
        return real(src, dst, *args, **kwargs)

    monkeypatch.setattr(shutil, "copyfile", failing)


def _source(path) -> str:
    if path.suffix in (".flac", ".mp3"):
        ffmpeg("-f", "lavfi", "-i", "sine=d=3", path)
    else:
        ffmpeg(
            "-f", "lavfi", "-i", "testsrc=s=64x64:r=10:d=3", "-f", "lavfi", "-i", "sine=d=3",
            "-shortest", path,
        )  # fmt: skip
    return str(path)


def _compress(src, keep):
    ok, error, *_ = compressor._compress_one(
        src, "h264", 30, "ultrafast", 1, keep_original=keep, encoder="libx264"
    )
    return ok, error


def _toolbox(src, keep):
    ok, error, *_ = toolbox._toolbox_fix_one(src, {"trim_end": 1}, 1, keep_original=keep)
    return ok, error


def _audio_compress(src, keep):
    return audio_compressor._compress_one(src, "libmp3lame", ".mp3", 96, 1, keep_original=keep)


def _audio_trim(src, keep):
    return audio_toolbox._toolbox_fix_one(src, {"trim_end": 1}, keep, 1)


JOBS = [
    ("a.mp4", "a.mp4", _compress),
    ("a.webm", "a.mkv", _compress),
    ("a.mp4", "a.mp4", _toolbox),
    ("a.mp3", "a.mp3", _audio_compress),
    ("a.flac", "a.mp3", _audio_compress),
    ("a.mp3", "a.mp3", _audio_trim),
]
IDS = ["compress", "compress-remux", "toolbox", "audio", "audio-new-name", "audio-trim"]


def _files(folder) -> dict[str, bytes]:
    return {
        str(p.relative_to(folder)): p.read_bytes()
        for p in folder.rglob("*")
        if p.is_file() and p.name not in (".ignore", ".plexignore")
    }


@pytest.fixture
def media(tmp_path):
    folder = tmp_path / "media"
    folder.mkdir()
    return folder


@pytest.mark.media
@needs_ffmpeg
@pytest.mark.parametrize("keep", [True, False], ids=["keep", "delete"])
@pytest.mark.parametrize("name,result,job", JOBS, ids=IDS)
def test_a_failed_move_off_the_scratch_disk_leaves_the_source(
    media, scratch, full_disk, name, result, job, keep
):
    src = _source(media / name)
    before = _files(media)

    ok, error = job(src, keep)

    assert not ok and "No space left" in error
    assert _files(media) == before
    assert list(scratch.iterdir()) == []


@pytest.mark.media
@needs_ffmpeg
@pytest.mark.parametrize("keep", [True, False], ids=["keep", "delete"])
@pytest.mark.parametrize("name,result,job", JOBS, ids=IDS)
def test_a_result_from_the_scratch_disk_takes_the_sources_place(
    media, scratch, name, result, job, keep
):
    src = _source(media / name)
    original = (media / name).read_bytes()

    ok, error = job(src, keep)

    assert ok, error
    files = _files(media)
    assert sorted(files) == sorted(
        [
            result,
            f"_originals/video/{name}"
            if not name.endswith((".mp3", ".opus", ".m4a", ".flac", ".wav"))
            else f"_originals/audio/{name}",
        ]
        if keep
        else [result]
    )
    assert files[result] != original
    assert list(scratch.iterdir()) == []


def _move_aside(src):
    aside = os.path.join(os.path.dirname(src), "_originals", os.path.basename(src))
    os.makedirs(os.path.dirname(aside), exist_ok=True)
    os.rename(src, aside)
    return SimpleNamespace(undo=lambda: os.rename(aside, src), done=lambda _result: None)


def _pair(media, dst_name):
    (media / "a.avi").write_bytes(b"source")
    (media / ".compressing-1.tmp").write_bytes(b"result")
    return str(media / ".compressing-1.tmp"), str(media / "a.avi"), str(media / dst_name)


@pytest.mark.parametrize("dst_name", ["a.avi", "a.mkv"])
@pytest.mark.parametrize("move_aside", [_move_aside, None], ids=["keep", "delete"])
def test_a_failed_rename_into_place_leaves_the_source(media, monkeypatch, dst_name, move_aside):
    tmp, src, dst = _pair(media, dst_name)

    def failing(a, b):
        raise OSError("rename refused")

    monkeypatch.setattr(common.os, "replace", failing)

    with pytest.raises(OSError, match="rename refused"):
        common.replace_source(tmp, src, dst, move_aside)

    assert _files(media) == {"a.avi": b"source"}


def test_a_source_that_cannot_be_deleted_takes_the_result_back_out(media, monkeypatch):
    tmp, src, dst = _pair(media, "a.mkv")
    real = os.remove

    def failing(path):
        if path == src:
            raise OSError("read-only")
        real(path)

    monkeypatch.setattr(common.os, "remove", failing)

    with pytest.raises(OSError, match="read-only"):
        common.replace_source(tmp, src, dst, None)

    assert _files(media) == {"a.avi": b"source"}


@pytest.mark.parametrize("move_aside", [_move_aside, None], ids=["keep", "delete"])
def test_a_source_deleted_during_the_job_is_not_brought_back(media, move_aside):
    tmp, src, dst = _pair(media, "a.avi")
    os.remove(src)

    with pytest.raises(FileNotFoundError):
        common.replace_source(tmp, src, dst, move_aside)

    assert _files(media) == {}


@pytest.mark.parametrize("dst_name", ["a.heic", "a.jpg"])
@pytest.mark.parametrize("keep", [True, False], ids=["keep", "delete"])
def test_a_failed_move_off_the_scratch_disk_leaves_the_photo(
    fs_db, media, scratch, full_disk, dst_name, keep
):
    src = media / "a.heic"
    src.write_bytes(b"original")
    with fs_db() as db:
        library = ImageLibrary(name="L", path=str(media))
        db.add(library)
        db.flush()
        row = ImageFile(
            library_id=library.id, path=str(src), filename=src.name, extension="heic", size=8
        )
        db.add(row)
        db.commit()
        image_id = row.id
    tmp = scratch / ".compressing-1.jpg"
    tmp.write_bytes(b"result")

    with pytest.raises(OSError, match="No space left"):
        image_replace.replace_original(
            image_id, str(src), str(tmp), lambda _: str(media / dst_name), keep
        )

    assert _files(media) == {"a.heic": b"original"}
    with fs_db() as db:
        assert db.get(ImageFile, image_id).path == str(src)


@pytest.mark.media
@needs_ffmpeg
@pytest.mark.parametrize("keep", [True, False], ids=["keep", "delete"])
@pytest.mark.parametrize("name,result,job", JOBS, ids=IDS)
def test_a_file_replaced_while_the_job_ran_is_left_alone(
    media, monkeypatch, name, result, job, keep
):
    """A restore, a tag edit or another job put something else there."""
    src = _source(media / name)
    real = file_props.copy_props

    def then_replaced(old, new):
        real(old, new)
        (media / "newer").write_bytes(b"the restored original")
        os.replace(media / "newer", src)

    monkeypatch.setattr(file_props, "copy_props", then_replaced)

    ok, error = job(src, keep)

    assert not ok and "changed while" in error
    assert _files(media) == {name: b"the restored original"}
