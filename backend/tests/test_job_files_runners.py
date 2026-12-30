"""Every runner reports each of its files: how far along it is, and what became of it."""

import os
from types import SimpleNamespace

import pytest

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.file import File
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services import (
    audio_compressor,
    audio_toolbox,
    compressor,
    image_compressor,
    image_upscaler,
    job_files,
    splice,
    toolbox,
)
from app.services.job_files import ClaimedFile

MODELS = {
    "video": (Library, File),
    "audio": (AudioLibrary, AudioFile),
    "image": (ImageLibrary, ImageFile),
}


@pytest.fixture
def env(fs_db, tmp_path, monkeypatch):
    for module in (
        compressor,
        toolbox,
        audio_compressor,
        audio_toolbox,
        image_compressor,
        image_upscaler,
        splice,
    ):
        monkeypatch.setattr(module, "SessionLocal", fs_db)
    monkeypatch.setattr("app.services.fs_watcher._apply", lambda *a: True)

    def seed(kind, job_type, names):
        library_model, file_model = MODELS[kind]
        with fs_db() as db:
            library = library_model(name="L", path=str(tmp_path))
            job = Job(type=job_type, status=JobStatus.PENDING)
            db.add_all([library, job])
            db.flush()
            rows = []
            for name in names:
                path = tmp_path / name
                path.write_bytes(b"x" * 10)
                rows.append(
                    file_model(
                        library_id=library.id,
                        path=str(path),
                        filename=name,
                        extension=path.suffix.lstrip("."),
                        size=10,
                    )
                )
            db.add_all(rows)
            db.commit()
            ids, paths, job_id = [r.id for r in rows], [r.path for r in rows], job.id
        held = [ClaimedFile(i, p, 10) for i, p in zip(ids, paths, strict=True)]
        job_files.claim(job_id, kind, held)
        return SimpleNamespace(job_id=job_id, ids=ids, paths=paths)

    return SimpleNamespace(seed=seed, dir=tmp_path)


def _files(job_id):
    return job_files.snapshot(job_id)["files"]


def _outcome(entry):
    return entry["state"], entry["result_path"], entry["result_size"], entry["error"]


def _good_and_bad(seeded, seen, new_ext=None):
    """A stand-in for a runner's own work on one file: the first file works, the second fails."""

    def work(path, *args, progress_cb=None, **kwargs):
        seen.append(dict(job_files.active_progress(seeded.job_id)))
        progress_cb(0.5)
        seen.append(dict(job_files.active_progress(seeded.job_id)))
        if path != seeded.paths[0]:
            return False, "encoder failed", None
        final = os.path.splitext(path)[0] + (new_ext or os.path.splitext(path)[1])
        with open(final, "wb") as f:
            f.write(b"12345")
        return True, None, final

    return work


def _check(seeded, seen, result):
    first, second = seeded.ids
    assert seen == [{first: 0}, {first: 0.5}, {second: 0}, {second: 0.5}]
    good, bad = _files(seeded.job_id)
    assert _outcome(good) == ("done", result, 5, None)
    assert _outcome(bad) == ("failed", None, None, "encoder failed")


def test_compress_and_a_new_extension(env, monkeypatch):
    s, seen = env.seed("video", JobType.COMPRESS, ["a.avi", "b.mkv"]), []
    work = _good_and_bad(s, seen, ".mkv")
    monkeypatch.setattr(compressor, "_compress_one", lambda *a, **k: (*work(*a, **k), False))
    monkeypatch.setattr(compressor, "_rescan_after_job", lambda *a, **k: None)
    compressor.run_compress_job(s.job_id, s.paths, "hevc", 28, "medium")
    _check(s, seen, str(env.dir / "a.mkv"))


def test_toolbox(env, monkeypatch):
    s, seen = env.seed("video", JobType.TOOLBOX_FIX, ["a.mp4", "b.mp4"]), []
    work = _good_and_bad(s, seen)
    monkeypatch.setattr(toolbox, "_toolbox_fix_one", lambda *a, **k: (*work(*a, **k), False))
    monkeypatch.setattr(toolbox, "_rescan_after_job", lambda *a, **k: None)
    toolbox.run_toolbox_job(s.job_id, s.paths, {"faststart": True})
    _check(s, seen, s.paths[0])


def test_audio_toolbox_and_a_new_extension(env, monkeypatch):
    s, seen = env.seed("audio", JobType.AUDIO_TOOLBOX, ["a.opus", "b.opus"]), []
    work = _good_and_bad(s, seen, ".m4a")
    monkeypatch.setattr(audio_toolbox, "_toolbox_fix_one", lambda *a, **k: work(*a, **k)[:2])
    audio_toolbox.run_audio_toolbox_job(s.job_id, s.ids, {"to_m4a": True}, True)
    _check(s, seen, str(env.dir / "a.m4a"))


def test_audio_compress_and_a_skipped_file(env, monkeypatch):
    s, seen = env.seed("audio", JobType.AUDIO_COMPRESS, ["a.flac", "b.flac", "c.mp3"]), []
    work = _good_and_bad(s, seen, ".mp3")
    monkeypatch.setattr(audio_compressor, "_compress_one", lambda *a, **k: work(*a, **k)[:2])
    monkeypatch.setattr(
        audio_compressor.audio_scanner,
        "probe_audio_metadata",
        lambda path: {"codec_name": path.rsplit(".", 1)[1], "bitrate": 64_000, "duration": 1.0},
    )
    monkeypatch.setattr(audio_compressor, "is_already_at_target", lambda codec, *a: codec == "mp3")
    monkeypatch.setattr(
        audio_compressor,
        "get_available_audio_codecs",
        lambda: [{"id": "mp3", "encoder": "libmp3lame", "ext": ".mp3"}],
    )
    audio_compressor.run_audio_compress_job(s.job_id, s.paths, "mp3", 128, True)
    good, bad, skipped = _files(s.job_id)
    assert _outcome(good) == ("done", str(env.dir / "a.mp3"), 5, None)
    assert _outcome(bad) == ("failed", None, None, "encoder failed")
    assert _outcome(skipped) == ("skipped", None, None, "Already at target")


def test_one_file_raising_is_that_files_failure(env, monkeypatch):
    s = env.seed("video", JobType.COMPRESS, ["a.mp4"])

    def boom(*a, **k):
        raise RuntimeError("probe exploded")

    monkeypatch.setattr(compressor, "_compress_one", boom)
    compressor.run_compress_job(s.job_id, s.paths, "hevc", 28, "medium")
    assert _outcome(_files(s.job_id)[0]) == ("failed", None, None, "probe exploded")


def test_a_cancelled_file_has_no_result(env, monkeypatch):
    s = env.seed("video", JobType.COMPRESS, ["a.mp4"])
    monkeypatch.setattr(
        compressor, "_compress_one", lambda *a, **k: (False, "Cancelled", None, False)
    )
    compressor.run_compress_job(s.job_id, s.paths, "hevc", 28, "medium")
    job_files.release(s.job_id)
    assert _files(s.job_id)[0]["state"] == "queued"


def _image_result(s, seeded, seen):
    seen.append(dict(job_files.active_progress(seeded.job_id)))
    n = seeded.ids.index(s.id)
    base = {"id": s.id, "output": None, "skipped": None, "error": None, "clip": None, "name": "n"}
    return (
        base
        | [
            {"output": s.path},
            {"error": "encoder failed"},
            {"skipped": "would be larger"},
        ][n]
    )


def _check_images(seeded, seen):
    assert seen == [{i: 0} for i in seeded.ids]
    good, bad, skipped = _files(seeded.job_id)
    assert _outcome(good) == ("done", seeded.paths[0], 10, None)
    assert _outcome(bad) == ("failed", None, None, "encoder failed")
    assert _outcome(skipped) == ("skipped", None, None, "would be larger")


def test_image_compress(env, monkeypatch):
    s, seen = env.seed("image", JobType.IMAGE_COMPRESS, ["a.jpg", "b.jpg", "c.jpg"]), []
    monkeypatch.setattr(image_compressor.live_photo, "find_clips", lambda paths: {})
    monkeypatch.setattr(
        image_compressor, "_compress_if_writable", lambda src, *a: _image_result(src, s, seen)
    )
    image_compressor.run_image_compress_job(s.job_id, s.ids, "webp", 80, None, False, True, "skip")
    _check_images(s, seen)


def test_image_upscale(env, monkeypatch):
    s, seen = env.seed("image", JobType.IMAGE_UPSCALE, ["a.jpg", "b.jpg", "c.jpg"]), []
    monkeypatch.setattr(image_upscaler, "verify_tier_files", lambda tier: None)
    monkeypatch.setattr(image_upscaler, "header_size", lambda path: (64, 64))
    monkeypatch.setattr(image_upscaler, "release_sessions", lambda: None)
    fractions = []

    def one(src, *args):
        result = _image_result(src, s, seen)
        args[-1]()  # the only tile of a 64 pixel image
        fractions.append(job_files.active_progress(s.job_id)[src.id])
        return result

    monkeypatch.setattr(image_upscaler, "_upscale_one", one)
    image_upscaler.run_image_upscale_job(s.job_id, s.ids, "fast", 4, True)
    _check_images(s, seen)
    assert fractions == [1.0, 1.0, 1.0]


def test_splice_reports_the_merge_for_every_source(env, monkeypatch):
    s, seen = env.seed("video", JobType.SPLICE_MERGE, ["a.mp4", "b.mp4"]), []
    merged = env.dir / "joined.mp4"

    def merge(ids, paths, settings, progress, *a):
        progress(0.25)
        seen.append(dict(job_files.active_progress(s.job_id)))
        merged.write_bytes(b"12345")
        return str(merged)

    monkeypatch.setattr(splice, "perform_merge", merge)
    splice.run_splice_job(s.job_id, s.ids, s.paths, {})
    assert seen == [{i: 0.25 for i in s.ids}]
    assert [_outcome(f) for f in _files(s.job_id)] == [("done", str(merged), 5, None)] * 2


def test_a_failed_splice_fails_every_source(env, monkeypatch):
    s = env.seed("video", JobType.SPLICE_MERGE, ["a.mp4", "b.mp4"])

    def merge(*a):
        raise RuntimeError("no space left")

    monkeypatch.setattr(splice, "perform_merge", merge)
    splice.run_splice_job(s.job_id, s.ids, s.paths, {})
    assert [f["error"] for f in _files(s.job_id)] == ["no space left"] * 2
