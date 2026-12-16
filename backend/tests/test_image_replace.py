import hashlib
import os
import shutil
import types

import pytest

from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.original import Backup
from app.services import common, image_replace, originals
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
            return None if r is None else r.path

    def records() -> list[Backup]:
        with fs_db() as db:
            return db.query(Backup).order_by(Backup.id).all()

    backups = tmp_path / "_originals" / "image"
    return types.SimpleNamespace(
        dir=tmp_path, backups=backups, add=add, tmp_file=tmp_file, row=row, records=records
    )


def same(p):
    return p


def _fail_the_swap(monkeypatch, tmp: str) -> None:
    real_replace = os.replace

    def failing(a, b):
        if str(a) == tmp:
            raise OSError("disk full")
        return real_replace(a, b)

    monkeypatch.setattr(image_replace.os, "replace", failing)


def _fail_move(monkeypatch, source: str) -> None:
    real_move = shutil.move

    def failing(a, b, *args, **kw):
        if str(a) == source:
            raise OSError("cannot move")
        return real_move(a, b, *args, **kw)

    monkeypatch.setattr(originals.shutil, "move", failing)


def test_same_path_keeping_the_original_backs_it_up_and_forgets_the_row(env):
    fid, path = env.add("a.jpg")
    assert replace_original(fid, path, env.tmp_file(), same, True) == path
    assert open(path, "rb").read() == b"new"
    assert (env.backups / "a.jpg").read_bytes() == b"original"
    assert env.row(fid) is None
    assert not common.apply_lock.locked()


def test_the_backup_records_the_exact_result(env):
    fid, path = env.add("a.jpg")
    replace_original(fid, path, env.tmp_file(b"result-bytes"), same, True)
    [record] = env.records()
    assert (record.kind, record.original_path, record.result_path) == ("image", path, path)
    assert record.result_size == 12
    assert record.result_hash == hashlib.sha256(b"result-bytes").hexdigest()


def test_without_keeping_originals_nothing_is_backed_up(env):
    fid, path = env.add("a.jpg")
    assert replace_original(fid, path, env.tmp_file(), same, False) == path
    assert open(path, "rb").read() == b"new"
    assert not env.backups.exists() and env.records() == []
    assert env.row(fid) is None


@pytest.mark.parametrize("name,dest_name", [("a.jpg", "a.jpg"), ("IMG_1.HEIC", "IMG_1.jpg")])
def test_a_failed_swap_leaves_the_original_and_no_record(env, monkeypatch, name, dest_name):
    fid, path = env.add(name)
    tmp = env.tmp_file()
    _fail_the_swap(monkeypatch, tmp)
    with pytest.raises(OSError):
        replace_original(fid, path, tmp, lambda p: str(env.dir / dest_name), True)
    assert open(path, "rb").read() == b"original"
    assert env.row(fid) == path and env.records() == []
    assert not common.apply_lock.locked()


def test_a_back_up_that_fails_after_the_renamed_result_landed_takes_it_out(env, monkeypatch):
    fid, path = env.add("IMG_1.HEIC")
    _fail_move(monkeypatch, path)
    dest = str(env.dir / "IMG_1.jpg")
    with pytest.raises(OSError):
        replace_original(fid, path, env.tmp_file(), lambda p: dest, True)
    assert open(path, "rb").read() == b"original"
    assert not os.path.exists(dest)
    assert env.row(fid) == path and env.records() == []


def test_a_free_name_leaves_the_neighbour_byte_identical(env):
    fid, path = env.add("IMG_1.HEIC")
    _, neighbour = env.add("IMG_1.jpg", b"neighbour")
    dest = str(env.dir / "IMG_1_1.jpg")
    assert replace_original(fid, path, env.tmp_file(), lambda p: dest, True) == dest
    assert open(neighbour, "rb").read() == b"neighbour"
    assert open(dest, "rb").read() == b"new"
    assert (env.backups / "IMG_1.HEIC").read_bytes() == b"original"
    assert env.records()[0].result_path == dest


def test_a_second_swap_keeps_both_originals(env):
    fid, path = env.add("a.jpg")
    replace_original(fid, path, env.tmp_file(b"one"), same, True)
    fid, path = env.add("a.jpg", b"one")
    replace_original(fid, path, env.tmp_file(b"two"), same, True)
    assert (env.backups / "a.jpg").read_bytes() == b"original"
    assert (env.backups / "a_1.jpg").read_bytes() == b"one"


def test_the_name_is_chosen_under_the_apply_lock(env):
    fid, path = env.add("a.jpg")
    held = []

    def choose(p):
        held.append(common.apply_lock.locked())
        return p

    replace_original(fid, path, env.tmp_file(), choose, False)
    assert held == [True]


def _clip(env, name="a.mov", shared=False):
    p = env.dir / name
    p.write_bytes(b"clip")
    return ClipInfo(path=str(p), size=4, shared=shared)


def test_a_clip_is_backed_up_under_the_photos_name(env):
    fid, path = env.add("a.jpg")
    clip = _clip(env)
    replace_original(fid, path, env.tmp_file(), same, True, clip)
    assert (env.backups / "a.mov").read_bytes() == b"clip"
    assert not os.path.exists(clip.path)
    assert env.records()[0].clip_size == 4


def test_a_clip_is_deleted_when_originals_are_not_kept(env):
    fid, path = env.add("a.jpg")
    clip = _clip(env)
    replace_original(fid, path, env.tmp_file(), same, False, clip)
    assert not os.path.exists(clip.path)
    assert not env.backups.exists()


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
    assert env.row(fid) is None


def test_a_clip_is_deleted_when_the_row_is_gone_and_originals_are_not_kept(env):
    fid, path = env.add("a.jpg")
    clip = _clip(env)
    with image_replace.SessionLocal() as db:
        db.delete(db.get(ImageFile, fid))
        db.commit()
    assert replace_original(fid, path, env.tmp_file(), same, False, clip) == path
    assert not os.path.exists(clip.path)


@pytest.mark.parametrize("keep", [True, False])
def test_a_shared_clip_is_never_moved_or_deleted(env, keep):
    fid, path = env.add("a.jpg")
    clip = _clip(env, shared=True)
    replace_original(fid, path, env.tmp_file(), same, keep, clip)
    assert open(clip.path, "rb").read() == b"clip"
    assert not (env.backups / "a.mov").exists()


def test_a_swap_failure_puts_photo_and_clip_back(env, monkeypatch):
    fid, path = env.add("a.jpg")
    clip = _clip(env)
    tmp = env.tmp_file()
    _fail_the_swap(monkeypatch, tmp)
    with pytest.raises(OSError):
        replace_original(fid, path, tmp, same, True, clip)
    assert open(path, "rb").read() == b"original"
    assert open(clip.path, "rb").read() == b"clip"
    assert env.row(fid) == path and env.records() == []


def test_a_clip_that_cannot_be_backed_up_leaves_everything_in_place(env, monkeypatch):
    fid, path = env.add("IMG_1.HEIC")
    clip = _clip(env, "IMG_1.MOV")
    _fail_move(monkeypatch, clip.path)
    dest = str(env.dir / "IMG_1.jpg")
    with pytest.raises(OSError):
        replace_original(fid, path, env.tmp_file(), lambda p: dest, True, clip)
    assert open(path, "rb").read() == b"original"
    assert open(clip.path, "rb").read() == b"clip"
    assert not os.path.exists(dest)
    assert env.row(fid) == path and env.records() == []
