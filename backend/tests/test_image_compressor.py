import json
import os
import threading
import types

import pytest
from PIL import Image

from app.models.image import ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobLog, JobStatus, JobType
from app.models.settings import set_setting
from app.services import common, image_compress_io, image_compressor, image_replace, stats
from app.services.live_photo import ClipInfo


def _picture(path, size=(64, 48), fmt="JPEG"):
    Image.effect_noise(size, 60).convert("RGB").save(path, format=fmt, quality=95)


@pytest.fixture
def env(fs_db, tmp_path, monkeypatch):
    for mod in (image_compressor, image_replace):
        monkeypatch.setattr(mod, "SessionLocal", fs_db)
    applied, credits, pairs = [], [], {}
    monkeypatch.setattr(
        image_compressor.fs_watcher, "_apply", lambda kind, lib, ch: applied.append((kind, lib, ch))
    )
    monkeypatch.setattr(stats, "note_bytes", lambda *a: credits.append(a))
    monkeypatch.setattr(image_compressor.live_photo, "find_clips", lambda paths: dict(pairs))
    with fs_db() as db:
        lib = ImageLibrary(name="L", path=str(tmp_path))
        db.add(lib)
        db.commit()
        lib_id = lib.id

    def add(name, fmt="JPEG", data=None):
        p = tmp_path / name
        if data is not None:
            p.write_bytes(data)
        else:
            _picture(p, fmt=fmt)
        with fs_db() as db:
            row = ImageFile(
                library_id=lib_id,
                path=str(p),
                filename=name,
                extension=p.suffix,
                size=p.stat().st_size,
            )
            db.add(row)
            db.commit()
            return row.id, p

    def clip(photo, shared=False):
        c = photo.with_suffix(".mov")
        c.write_bytes(b"clip")
        pairs[str(photo)] = ClipInfo(path=str(c), size=4, shared=shared)
        return c

    def run(ids, fmt="jpeg", quality=60, max_res=None, strip=False, keep=True, live="keep_clip"):
        with fs_db() as db:
            job = Job(type=JobType.IMAGE_COMPRESS, status=JobStatus.PENDING, library_id=lib_id)
            db.add(job)
            db.commit()
            job_id = job.id
        image_compressor.run_image_compress_job(
            job_id, ids, fmt, quality, max_res, strip, keep, live
        )
        with fs_db() as db:
            j = db.get(Job, job_id)
            db.refresh(j)
            db.expunge(j)
        return j

    def row(image_id):
        with fs_db() as db:
            r = db.get(ImageFile, image_id)
            return None if r is None else (r.path, r.status)

    return types.SimpleNamespace(
        dir=tmp_path,
        add=add,
        clip=clip,
        run=run,
        row=row,
        applied=applied,
        credits=credits,
        lib_id=lib_id,
    )


def _results(job):
    return json.loads(job.settings)["results"]


def _no_temp(d):
    assert not [f for f in os.listdir(d) if "compressing" in f]


def test_jpeg_compressed_in_place_keeps_original_in_quarantine(env):
    fid, p = env.add("a.jpg")
    before = p.stat().st_size
    job = env.run([fid], keep=True)
    assert job.status == JobStatus.COMPLETED and job.progress == 100.0
    assert job.processed_files == 1 and job.total_files == 1
    assert (env.dir / "_quarantine" / "a.jpg").stat().st_size == before
    assert Image.open(p).format == "JPEG"
    assert env.row(fid)[1] == ImageStatus.QUARANTINED
    _no_temp(env.dir)
    res = _results(job)[0]
    assert res["id"] == fid and res["output"] == str(p)
    assert res["skipped"] is None and res["error"] is None and res["clip"] is None
    assert env.applied and env.applied[0][0] == "image" and str(p) in env.applied[0][2]


def test_png_to_png_without_keep_forgets_the_row(env):
    fid, p = env.add("a.png", fmt="PNG")
    job = env.run([fid], fmt="same", keep=False)
    assert job.status == JobStatus.COMPLETED
    assert p.exists() and not (env.dir / "_quarantine").exists()
    assert env.row(fid) is None
    _no_temp(env.dir)


def test_heic_style_rename_never_touches_a_neighbour(env):
    fid, p = env.add("a.png", fmt="PNG")
    other = env.dir / "a.jpg"
    other.write_bytes(b"neighbour")
    job = env.run([fid], fmt="jpeg", keep=False)
    assert job.status == JobStatus.COMPLETED
    assert (env.dir / "a_1.jpg").exists() and not p.exists()
    assert other.read_bytes() == b"neighbour"
    assert _results(job)[0]["output"] == str(env.dir / "a_1.jpg")


def test_a_bigger_result_is_kept_and_bytes_are_credited_per_success(env):
    src = env.dir / "low.jpg"
    Image.effect_noise((64, 48), 60).convert("RGB").save(src, format="JPEG", quality=20)
    fid, p = env.add("a.jpg", data=src.read_bytes())
    before = p.stat().st_size
    job = env.run([fid], quality=100)
    assert _results(job)[0]["output"]
    assert len(env.credits) == 1
    job_id, b_in, b_out, secs = env.credits[0]
    assert b_in == before and b_out == p.stat().st_size and secs == 0
    assert b_out > b_in


def test_one_bad_file_does_not_stop_the_rest_and_some_failing_completes(env):
    bad, _ = env.add("bad.jpg", data=b"not an image")
    good, gp = env.add("good.jpg")
    job = env.run([bad, good])
    assert job.status == JobStatus.COMPLETED
    res = _results(job)
    assert res[0]["skipped"] == "could not read image" and res[0]["error"] is None
    assert res[1]["output"] == str(gp)
    assert "not compressed" in (job.error or "")
    _no_temp(env.dir)
    assert (env.dir / "bad.jpg").read_bytes() == b"not an image"


def test_all_failing_is_failed_but_skips_alone_are_not(env, monkeypatch):
    a, _ = env.add("a.jpg")
    b, _ = env.add("b.jpg")

    def boom(*args, **kw):
        raise RuntimeError("disk exploded")

    monkeypatch.setattr(image_compressor.image_compress_io, "encode_image", boom)
    job = env.run([a, b])
    assert job.status == JobStatus.FAILED
    assert all(r["error"] for r in _results(job))
    _no_temp(env.dir)

    gone, gp = env.add("gone.jpg")
    gp.unlink()
    job = env.run([gone])
    assert job.status == JobStatus.COMPLETED
    assert _results(job)[0]["skipped"]


def test_cancel_mid_job_leaves_the_rest_untouched(env, monkeypatch):
    a, ap = env.add("a.jpg")
    b, bp = env.add("b.jpg")
    b_before = bp.read_bytes()
    real = image_compress_io.encode_image
    calls = []

    def cancelling(*args, **kw):
        calls.append(1)
        out = real(*args, **kw)
        for jid in list(common._cancel_flags):
            common.request_cancel(jid)
        return out

    monkeypatch.setattr(image_compressor.image_compress_io, "encode_image", cancelling)
    job = env.run([a, b])
    assert job.status == JobStatus.CANCELLED
    assert len(calls) == 1 and bp.read_bytes() == b_before
    assert env.row(b)[1] != ImageStatus.QUARANTINED
    assert not common.should_cancel(job.id)


def test_quarantined_and_missing_rows_are_skipped_with_a_reason(env, fs_db):
    q, qp = env.add("q.jpg")
    with fs_db() as db:
        db.get(ImageFile, q).status = ImageStatus.QUARANTINED
        db.commit()
    job = env.run([9999, q])
    res = _results(job)
    assert res[0] == {
        "id": 9999,
        "output": None,
        "skipped": "image no longer in the library",
        "error": None,
        "clip": None,
    }
    assert res[1]["id"] == q and res[1]["skipped"] and not res[1]["output"]
    assert job.status == JobStatus.COMPLETED
    assert job.total_files == 2 and job.processed_files == 2 and job.progress == 100.0


def test_a_missing_row_between_good_files_keeps_progress_consistent(env):
    a, ap = env.add("a.jpg")
    b, bp = env.add("b.jpg")
    job = env.run([a, 9999, b])
    res = _results(job)
    assert [r["id"] for r in res] == [a, 9999, b]
    assert res[0]["output"] and res[1]["skipped"] and res[2]["output"]
    assert job.total_files == 3 and job.processed_files == 3
    assert "1 file(s) not compressed" in (job.error or "")


def test_keep_clip_leaves_the_clip_in_place(env):
    fid, p = env.add("a.jpg")
    c = env.clip(p)
    job = env.run([fid], live="keep_clip")
    assert c.exists() and _results(job)[0]["output"] == str(p)
    assert _results(job)[0]["clip"] is None


def test_skip_skips_live_photos_only(env):
    fid, p = env.add("a.jpg")
    c = env.clip(p)
    plain, pp = env.add("b.jpg")
    before = p.read_bytes()
    job = env.run([fid, plain], live="skip")
    res = _results(job)
    assert res[0]["skipped"] == "Live Photo skipped" and p.read_bytes() == before and c.exists()
    assert res[1]["output"] == str(pp)
    assert job.status == JobStatus.COMPLETED


def test_remove_motion_quarantines_or_deletes_the_clip(env):
    fid, p = env.add("a.jpg")
    c = env.clip(p)
    job = env.run([fid], live="remove_motion", keep=True)
    assert not c.exists() and (env.dir / "_quarantine" / "a.mov").exists()
    assert _results(job)[0]["clip"] == "quarantined"

    fid2, p2 = env.add("b.jpg")
    c2 = env.clip(p2)
    job = env.run([fid2], live="remove_motion", keep=False)
    assert not c2.exists() and not (env.dir / "_quarantine" / "b.mov").exists()
    assert _results(job)[0]["clip"] == "deleted"


def test_a_clip_that_could_not_be_deleted_is_reported_truthfully(env, monkeypatch):
    fid, p = env.add("a.jpg")
    c = env.clip(p)
    real_remove = os.remove

    def failing(path, *a, **kw):
        if str(path) == str(c):
            raise OSError("read-only")
        return real_remove(path, *a, **kw)

    monkeypatch.setattr(image_replace.os, "remove", failing)
    job = env.run([fid], live="remove_motion", keep=False)
    assert c.exists()
    assert _results(job)[0]["output"] == str(p) and _results(job)[0]["clip"] == "delete failed"


def test_a_clip_that_left_is_credited_on_the_removal_side(env):
    fid, p = env.add("a.jpg")
    env.clip(p)
    before = p.stat().st_size
    env.run([fid], live="remove_motion", keep=True)
    _, b_in, b_out, _ = env.credits[0]
    assert b_in == before + 4 and b_out == p.stat().st_size
    refund = before + 4
    assert b_in - refund == 0 and b_out == p.stat().st_size


def test_a_deleted_clip_is_credited_too(env):
    fid, p = env.add("a.jpg")
    env.clip(p)
    before = p.stat().st_size
    env.run([fid], live="remove_motion", keep=False)
    assert env.credits[0][1] == before + 4


def test_a_clip_that_stayed_adds_nothing(env, monkeypatch):
    fid, p = env.add("a.jpg")
    env.clip(p, shared=True)
    before = p.stat().st_size
    env.run([fid], live="remove_motion", keep=False)
    fid2, p2 = env.add("b.jpg")
    env.clip(p2)
    before2 = p2.stat().st_size
    env.run([fid2], live="keep_clip")
    assert [c[1] for c in env.credits] == [before, before2]
    fid3, p3 = env.add("c.jpg")
    c3 = env.clip(p3)
    before3 = p3.stat().st_size
    real_remove = os.remove

    def failing(path, *a, **kw):
        if str(path) == str(c3):
            raise OSError("read-only")
        return real_remove(path, *a, **kw)

    monkeypatch.setattr(image_replace.os, "remove", failing)
    env.run([fid3], live="remove_motion", keep=False)
    assert env.credits[-1][1] == before3


def test_an_encode_error_is_an_error_and_all_failing_is_failed(env, monkeypatch):
    a, ap = env.add("a.jpg")
    before = ap.read_bytes()

    def full(*args, **kw):
        raise image_compress_io.EncodeError("could not encode image: OSError")

    monkeypatch.setattr(image_compressor.image_compress_io, "encode_image", full)
    job = env.run([a])
    res = _results(job)[0]
    assert job.status == JobStatus.FAILED
    assert res["error"] and res["skipped"] is None
    assert ap.read_bytes() == before
    _no_temp(env.dir)


def test_a_written_file_with_wrong_dimensions_is_an_error(env, monkeypatch):
    a, ap = env.add("a.jpg")
    before = ap.read_bytes()
    real = image_compress_io.encode_image

    def lying(*args, **kw):
        real(*args, **kw)
        return (1, 1)

    monkeypatch.setattr(image_compressor.image_compress_io, "encode_image", lying)
    job = env.run([a])
    res = _results(job)[0]
    assert job.status == JobStatus.FAILED
    assert "dimensions" in res["error"] and res["output"] is None
    assert ap.read_bytes() == before and not env.credits
    _no_temp(env.dir)


@pytest.mark.parametrize(
    ("fmt", "strip"), [("jpeg", True), ("webp", False), ("png", False), ("same", True)]
)
def test_keep_clip_is_skipped_when_the_result_cannot_carry_the_identifier(env, fmt, strip):
    fid, p = env.add("a.jpg")
    c = env.clip(p)
    photo_before, clip_before = p.read_bytes(), c.read_bytes()
    job = env.run([fid], fmt=fmt, strip=strip, live="keep_clip")
    res = _results(job)[0]
    assert res["skipped"] == "a Live Photo keeps its clip only as a JPEG with metadata kept"
    assert res["output"] is None and res["error"] is None
    assert p.read_bytes() == photo_before and c.read_bytes() == clip_before
    assert not (env.dir / "_quarantine").exists()
    _no_temp(env.dir)


def test_a_shared_clip_stays_and_the_result_says_so(env):
    fid, p = env.add("a.jpg")
    c = env.clip(p, shared=True)
    job = env.run([fid], live="remove_motion", keep=False)
    assert c.exists() and _results(job)[0]["clip"] == "shared clip kept"


def test_a_live_photo_needing_a_renamed_stem_is_skipped_untouched(env):
    fid, p = env.add("a.png", fmt="PNG")
    c = env.clip(p)
    (env.dir / "a.jpg").write_bytes(b"neighbour")
    before = p.read_bytes()
    job = env.run([fid], fmt="jpeg", live="remove_motion")
    res = _results(job)[0]
    assert res["skipped"] == "a file with that name already exists"
    assert p.read_bytes() == before and c.exists()
    assert not (env.dir / "a_1.jpg").exists()


def test_a_failed_photo_swap_leaves_the_clip_where_it_was(env, monkeypatch):
    fid, p = env.add("a.jpg")
    c = env.clip(p)

    def boom(*args, **kw):
        raise RuntimeError("swap failed")

    monkeypatch.setattr(image_compressor.image_replace, "replace_original", boom)
    job = env.run([fid], live="remove_motion")
    assert job.status == JobStatus.FAILED and c.exists() and p.exists()
    assert _results(job)[0]["clip"] is None
    _no_temp(env.dir)


def test_a_failing_progress_write_keeps_the_batch_record(env, monkeypatch):
    fid, p = env.add("a.jpg")
    real = image_compressor._set_job

    def flaky(job_id, **fields):
        if "processed_files" in fields and "status" not in fields:
            raise RuntimeError("database is locked")
        return real(job_id, **fields)

    monkeypatch.setattr(image_compressor, "_set_job", flaky)
    job = env.run([fid])
    assert job.status == JobStatus.COMPLETED
    assert _results(job)[0]["output"] == str(p)
    assert (env.dir / "_quarantine" / "a.jpg").exists()
    assert env.applied


def test_the_name_taking_between_check_and_swap_refuses_the_swap(env, monkeypatch):
    fid, p = env.add("a.png", fmt="PNG")
    c = env.clip(p)
    before = p.read_bytes()
    plan = image_compressor.image_compress_plan
    real, calls = plan.result_path, []

    def racing(path, fmt, *a):
        out = real(path, fmt, *a)
        calls.append(out)
        if len(calls) == 1:
            (env.dir / "a.jpg").write_bytes(b"neighbour")
        return out

    monkeypatch.setattr(plan, "result_path", racing)
    job = env.run([fid], fmt="jpeg", live="keep_clip")
    res = _results(job)[0]
    assert len(calls) >= 2
    assert res["output"] is None and res["skipped"] == "a file with that name already exists"
    assert p.read_bytes() == before and c.exists()
    assert (env.dir / "a.jpg").read_bytes() == b"neighbour"
    assert not (env.dir / "a_1.jpg").exists() and not (env.dir / "_quarantine").exists()
    assert env.row(fid)[1] != ImageStatus.QUARANTINED
    _no_temp(env.dir)


def test_files_run_side_by_side_up_to_the_setting(env, fs_db, monkeypatch):
    with fs_db() as db:
        set_setting(db, "max_concurrent_image_compress", "2")
    a, _ = env.add("a.jpg")
    b, _ = env.add("b.jpg")
    real = image_compress_io.encode_image
    together = threading.Barrier(2, timeout=10)

    def meeting(*args, **kw):
        together.wait()  # passes only while both files are being encoded at once
        return real(*args, **kw)

    monkeypatch.setattr(image_compressor.image_compress_io, "encode_image", meeting)
    job = env.run([a, b])
    assert job.status == JobStatus.COMPLETED
    assert [r["id"] for r in _results(job)] == [a, b]
    assert all(r["output"] for r in _results(job))


def test_every_file_is_logged_with_its_outcome(env, fs_db):
    good, _ = env.add("good.jpg")
    bad, _ = env.add("bad.jpg", data=b"not a picture")
    job = env.run([good, bad, 9999])
    with fs_db() as db:
        rows = db.query(JobLog).filter(JobLog.job_id == job.id).order_by(JobLog.id).all()
        lines = [(r.level, r.message) for r in rows]
    assert ("info", "Compressing: good.jpg") in lines
    assert ("info", "Done: good.jpg") in lines
    assert any(m.startswith("Skipped: bad.jpg") for _, m in lines)
    assert any("image no longer in the library" in m for _, m in lines)
    assert lines[-1] == ("info", "Compress complete — 1 succeeded, 2 not compressed")
