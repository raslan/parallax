"""The shared replace-original swap: real files in `tmp_path` and a private DB."""

import os
import shutil
import types

import pytest

from app.models.image import ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.services import common, image_replace
from app.services.image_replace import replace_original
from app.services.live_photo import ClipInfo


@pytest.fixture
def env(fs_db, tmp_path, monkeypatch):
    monkeypatch.setattr(image_replace, "SessionLocal", fs_db)
    with fs_db() as db:
        lib = ImageLibrary(name="L", path=str(tmp_path))
        db.add(lib)
        db.commit()
        lib_id = lib.id

    def add(name: str, data: bytes = b"original") -> tuple[int, str]:
        path = tmp_path / name
        path.write_bytes(data)
        with fs_db() as db:
            row = ImageFile(
                library_id=lib_id,
                path=str(path),
                filename=name,
                extension=os.path.splitext(name)[1],
                size=len(data),
            )
            db.add(row)
            db.commit()
            return row.id, str(path)

    def tmp_file(data: bytes = b"new") -> str:
        p = tmp_path / ".compressing-new.jpg"
        p.write_bytes(data)
        return str(p)

    def row(image_id: int):
        with fs_db() as db:
            r = db.get(ImageFile, image_id)
            return None if r is None else (r.path, r.status)

    return types.SimpleNamespace(dir=tmp_path, add=add, tmp_file=tmp_file, row=row)


def same(p):
    return p


# --------------------------------------------------------------------------- same path


def test_same_path_with_keep_originals_quarantines_the_original(env):
    fid, path = env.add("a.jpg")
    final = replace_original(fid, path, env.tmp_file(), same, True)
    assert final == path
    assert open(path, "rb").read() == b"new"
    assert (env.dir / "_quarantine" / "a.jpg").read_bytes() == b"original"
    assert env.row(fid) == (str(env.dir / "_quarantine" / "a.jpg"), ImageStatus.QUARANTINED)
    assert not common.apply_lock.locked()


def test_same_path_without_keep_originals_overwrites_and_forgets_the_row(env):
    fid, path = env.add("a.jpg")
    assert replace_original(fid, path, env.tmp_file(), same, False) == path
    assert open(path, "rb").read() == b"new"
    assert not (env.dir / "_quarantine").exists()
    assert env.row(fid) is None


def test_same_path_swap_failure_restores_the_original_and_commits_nothing(env, monkeypatch):
    fid, path = env.add("a.jpg")
    tmp = env.tmp_file()
    real_move = shutil.move

    def failing(a, b, *args, **kw):
        if str(a) == tmp:
            raise OSError("disk full")
        return real_move(a, b, *args, **kw)

    monkeypatch.setattr(image_replace.shutil, "move", failing)
    with pytest.raises(OSError):
        replace_original(fid, path, tmp, same, True)
    assert open(path, "rb").read() == b"original"
    assert env.row(fid)[0] == path and env.row(fid)[1] != ImageStatus.QUARANTINED
    assert not common.apply_lock.locked()


# --------------------------------------------------------------------------- different name


def test_different_name_swap_failure_takes_the_new_file_back_out(env, monkeypatch):
    fid, path = env.add("IMG_1.HEIC")
    tmp = env.tmp_file()

    def failing(row, clip=None):
        raise OSError("quarantine disk full")

    monkeypatch.setattr(image_replace, "move_to_quarantine", failing)
    dest = str(env.dir / "IMG_1.jpg")
    with pytest.raises(OSError):
        replace_original(fid, path, tmp, lambda p: dest, True)
    assert open(path, "rb").read() == b"original"
    assert not os.path.exists(dest)
    assert env.row(fid)[0] == path
    assert not common.apply_lock.locked()


def test_a_free_name_leaves_the_neighbour_byte_identical(env):
    fid, path = env.add("IMG_1.HEIC")
    _, neighbour = env.add("IMG_1.jpg", b"neighbour")
    dest = str(env.dir / "IMG_1_1.jpg")
    assert replace_original(fid, path, env.tmp_file(), lambda p: dest, True) == dest
    assert open(neighbour, "rb").read() == b"neighbour"
    assert open(dest, "rb").read() == b"new"
    assert (env.dir / "_quarantine" / "IMG_1.HEIC").read_bytes() == b"original"


def _link(fs_db, fid):
    with fs_db() as db:
        r = db.get(ImageFile, fid)
        return (
            None
            if r is None
            else (r.restore_result_path, r.restore_result_size, r.restore_result_hash)
        )


def test_keep_originals_records_the_exact_result(env, fs_db):
    import hashlib

    fid, path = env.add("a.jpg")
    replace_original(fid, path, env.tmp_file(b"result-bytes"), same, True)
    assert _link(fs_db, fid) == (path, 12, hashlib.sha256(b"result-bytes").hexdigest())


def test_a_renamed_result_is_recorded_under_its_own_path(env, fs_db):
    fid, path = env.add("IMG_1.HEIC")
    dest = str(env.dir / "IMG_1.jpg")
    replace_original(fid, path, env.tmp_file(), lambda p: dest, True)
    assert _link(fs_db, fid)[0] == dest


def test_a_second_swap_overwrites_the_link(env, fs_db):
    fid, path = env.add("a.jpg")
    replace_original(fid, path, env.tmp_file(b"one"), same, True)
    first = _link(fs_db, fid)
    with fs_db() as db:  # the row is restored, then processed again
        r = db.get(ImageFile, fid)
        r.path, r.status = path, ImageStatus.SCANNED
        db.commit()
    shutil.rmtree(env.dir / "_quarantine")
    replace_original(fid, path, env.tmp_file(b"second"), same, True)
    assert _link(fs_db, fid) != first and _link(fs_db, fid)[1] == 6


def test_without_keep_originals_nothing_is_recorded(env, fs_db):
    fid, path = env.add("a.jpg")
    replace_original(fid, path, env.tmp_file(), same, False)
    assert _link(fs_db, fid) is None  # the row is forgotten


def test_a_failed_swap_records_nothing(env, fs_db, monkeypatch):
    fid, path = env.add("a.jpg")
    tmp = env.tmp_file()
    real_move = shutil.move

    def failing(a, b, *args, **kw):
        if str(a) == tmp:
            raise OSError("disk full")
        return real_move(a, b, *args, **kw)

    monkeypatch.setattr(image_replace.shutil, "move", failing)
    with pytest.raises(OSError):
        replace_original(fid, path, tmp, same, True)
    assert _link(fs_db, fid) == (None, None, None)


def test_the_name_is_chosen_under_the_apply_lock(env):
    fid, path = env.add("a.jpg")
    held = []

    def choose(p):
        held.append(common.apply_lock.locked())
        return p

    replace_original(fid, path, env.tmp_file(), choose, False)
    assert held == [True]


# --------------------------------------------------------------------------- Live Photo clip


def _clip(env, name="a.mov", shared=False):
    p = env.dir / name
    p.write_bytes(b"clip")
    return ClipInfo(path=str(p), size=4, shared=shared)


def test_clip_is_quarantined_under_the_photos_stem(env):
    fid, path = env.add("a.jpg")
    clip = _clip(env)
    replace_original(fid, path, env.tmp_file(), same, True, clip)
    assert (env.dir / "_quarantine" / "a.mov").read_bytes() == b"clip"
    assert (env.dir / "_quarantine" / "a.jpg").read_bytes() == b"original"
    assert not os.path.exists(clip.path)
    assert open(path, "rb").read() == b"new"


def test_clip_is_deleted_when_originals_are_not_kept(env):
    fid, path = env.add("a.jpg")
    clip = _clip(env)
    replace_original(fid, path, env.tmp_file(), same, False, clip)
    assert not os.path.exists(clip.path)
    assert not (env.dir / "_quarantine").exists()
    assert env.row(fid) is None


def test_a_failed_clip_delete_is_logged_not_raised(env, monkeypatch, caplog):
    fid, path = env.add("a.jpg")
    clip = _clip(env)
    real_remove = os.remove

    def failing(p, *a, **kw):
        if str(p) == clip.path:
            raise OSError("read-only")
        return real_remove(p, *a, **kw)

    monkeypatch.setattr(image_replace.os, "remove", failing)
    with caplog.at_level("WARNING"):
        assert replace_original(fid, path, env.tmp_file(), same, False, clip) == path
    assert "Could not delete the clip" in caplog.text
    assert open(path, "rb").read() == b"new"
    assert env.row(fid) is None


def test_clip_is_deleted_when_the_row_is_gone_and_originals_are_not_kept(env):
    fid, path = env.add("a.jpg")
    clip = _clip(env)
    with image_replace.SessionLocal() as db:  # the photo already left the library
        db.delete(db.get(ImageFile, fid))
        db.commit()
    assert env.row(fid) is None
    assert replace_original(fid, path, env.tmp_file(), same, False, clip) == path
    assert open(path, "rb").read() == b"new"
    assert not os.path.exists(clip.path)
    assert not (env.dir / "_quarantine").exists()


@pytest.mark.parametrize("keep", [True, False])
def test_a_shared_clip_is_never_moved_or_deleted(env, keep):
    fid, path = env.add("a.jpg")
    clip = _clip(env, shared=True)
    replace_original(fid, path, env.tmp_file(), same, keep, clip)
    assert open(clip.path, "rb").read() == b"clip"
    assert not (env.dir / "_quarantine" / "a.mov").exists()


def test_a_swap_failure_puts_photo_and_clip_back(env, monkeypatch):
    fid, path = env.add("a.jpg")
    clip = _clip(env)
    tmp = env.tmp_file()
    real_move = shutil.move

    def failing(a, b, *args, **kw):
        if str(a) == tmp:
            raise OSError("disk full")
        return real_move(a, b, *args, **kw)

    monkeypatch.setattr(image_replace.shutil, "move", failing)
    with pytest.raises(OSError):
        replace_original(fid, path, tmp, same, True, clip)
    assert open(path, "rb").read() == b"original"
    assert open(clip.path, "rb").read() == b"clip"
    assert env.row(fid)[0] == path
    assert not common.apply_lock.locked()


def test_a_failed_clip_move_back_does_not_hide_the_swap_error(env, monkeypatch, caplog):
    fid, path = env.add("a.jpg")
    clip = _clip(env)
    tmp = env.tmp_file()
    q_clip = str(env.dir / "_quarantine" / "a.mov")
    real_move = shutil.move

    def failing(a, b, *args, **kw):
        if str(a) == tmp:
            raise OSError("disk full")
        if str(a) == q_clip:
            raise OSError("clip stuck")
        return real_move(a, b, *args, **kw)

    monkeypatch.setattr(image_replace.shutil, "move", failing)
    with caplog.at_level("WARNING"), pytest.raises(OSError, match="disk full"):
        replace_original(fid, path, tmp, same, True, clip)
    assert "Could not put the clip" in caplog.text
    assert open(path, "rb").read() == b"original"


def test_a_clip_that_cannot_be_quarantined_leaves_everything_in_place(env, monkeypatch):
    fid, path = env.add("IMG_1.HEIC")
    clip = _clip(env, "IMG_1.MOV")
    dest = str(env.dir / "IMG_1.jpg")
    real_move = shutil.move

    def failing(a, b, *args, **kw):
        if str(a) == clip.path:
            raise OSError("quarantine disk full")
        return real_move(a, b, *args, **kw)

    monkeypatch.setattr("app.services.image_quarantine.shutil.move", failing)
    with pytest.raises(OSError):
        replace_original(fid, path, env.tmp_file(), lambda p: dest, True, clip)
    assert open(path, "rb").read() == b"original"
    assert open(clip.path, "rb").read() == b"clip"
    assert not os.path.exists(dest)
    assert env.row(fid)[0] == path
