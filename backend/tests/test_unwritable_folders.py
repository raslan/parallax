"""A folder a job cannot write to fails the file before the encode, and says which folder."""

import os

import pytest
from sqlalchemy.orm import sessionmaker

from app.models.job import Job, JobStatus
from app.services import common, compressor, image_compressor
from app.services.common import request_cancel
from tests.test_compressor import _seed_job


@pytest.fixture
def lock_dir():
    locked = []

    def lock(path):
        os.chmod(path, 0o555)
        locked.append(path)

    yield lock
    for path in locked:
        os.chmod(path, 0o755)


@pytest.fixture
def no_scratch(tmp_path, monkeypatch):
    monkeypatch.setattr(common, "SCRATCH_DIR", str(tmp_path / "not-mounted"))


def test_writable_folders_pass_and_leave_nothing_behind(tmp_path, no_scratch):
    assert common.unwritable_folder(str(tmp_path / "a.mp4")) is None
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("locked", ["scratch", "media", "media/_originals"])
def test_each_folder_a_job_writes_to_is_checked(tmp_path, monkeypatch, lock_dir, locked):
    for name in ("scratch", "media/_originals"):
        (tmp_path / name).mkdir(parents=True)
    monkeypatch.setattr(common, "SCRATCH_DIR", str(tmp_path / "scratch"))
    lock_dir(tmp_path / locked)

    reason = common.unwritable_folder(str(tmp_path / "media" / "a.mp4"))

    assert reason is not None
    assert str(tmp_path / locked) in reason


def test_compress_fails_before_encoding_and_counts_the_failed_files(
    engine, tmp_path, monkeypatch, lock_dir, no_scratch
):
    job_id, paths = _seed_job(engine, tmp_path, n_files=2)
    monkeypatch.setattr(compressor, "SessionLocal", sessionmaker(bind=engine))

    def no_ffmpeg(*a, **k):
        raise AssertionError("encoded into a folder it cannot write")

    monkeypatch.setattr(compressor.subprocess, "Popen", no_ffmpeg)
    lock_dir(tmp_path)

    compressor.run_compress_job(job_id, paths, "hevc", 28, "medium")

    with sessionmaker(bind=engine)() as db:
        job = db.get(Job, job_id)
        assert job.status == JobStatus.FAILED
        assert job.processed_files == 2
        assert f"Cannot write to {tmp_path}" in job.error
        assert "GPU" not in job.error


def test_a_cancelled_compress_still_reports_what_had_failed(engine, tmp_path, monkeypatch):
    job_id, paths = _seed_job(engine, tmp_path, n_files=2)
    monkeypatch.setattr(compressor, "SessionLocal", sessionmaker(bind=engine))

    def fail_then_cancel(path, codec, crf, speed, job_id, **kw):
        request_cancel(job_id)
        return False, "disk full", None, False

    monkeypatch.setattr(compressor, "_compress_one", fail_then_cancel)

    compressor.run_compress_job(job_id, paths, "hevc", 28, "medium")

    with sessionmaker(bind=engine)() as db:
        job = db.get(Job, job_id)
        assert job.status == JobStatus.CANCELLED
        assert "disk full" in job.error


class _EncodedOk:
    returncode = 0

    def __init__(self, *a, **k):
        import io

        self.stdout = io.StringIO("")

    def wait(self):
        return 0

    def kill(self):
        pass


def test_a_failure_after_a_good_gpu_encode_is_not_called_a_gpu_failure(
    tmp_path, monkeypatch, no_scratch
):
    src = tmp_path / "a.mp4"
    src.write_bytes(b"x")

    def cannot_move(*a, **k):
        raise PermissionError(13, "Permission denied")

    monkeypatch.setattr(compressor.subprocess, "Popen", _EncodedOk)
    monkeypatch.setattr(compressor.media_length, "cut_short", lambda *a, **k: None)
    monkeypatch.setattr(compressor.file_props, "copy_props", lambda *a, **k: None)
    monkeypatch.setattr(compressor, "replace_source", cannot_move)

    ok, err, _, gpu_failed = compressor._compress_one(
        str(src), "hevc", 28, "medium", 987655, encoder="hevc_nvenc"
    )

    assert not ok
    assert not gpu_failed
    assert "GPU" not in err


def test_an_image_in_an_unwritable_folder_fails_without_encoding(tmp_path, lock_dir, no_scratch):
    src = image_compressor._Source(1, str(tmp_path / "a.png"), 1)
    lock_dir(tmp_path)

    result = image_compressor._compress_if_writable(src)

    assert f"Cannot write to {tmp_path}" in result["error"]
    assert result["output"] is None
