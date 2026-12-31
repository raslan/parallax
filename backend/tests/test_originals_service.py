import os
import shutil

import pytest

from app.models.original import Backup
from app.services import originals


@pytest.fixture
def db(fs_db):
    with fs_db() as session:
        yield session


def _file(path, data=b"original"):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return str(path)


def test_back_up_moves_into_the_kind_folder_and_records_it(db, tmp_path):
    src = _file(tmp_path / "a" / "movie.mp4")
    rec = originals.back_up(db, "video", src)
    assert rec.backup_path == str(tmp_path / "a" / "_originals" / "video" / "movie.mp4")
    assert rec.original_path == src
    assert rec.backup_size == len(b"original")
    assert rec.state == "done"
    assert not os.path.exists(src)
    assert (tmp_path / "a" / "_originals" / ".ignore").read_text() == ""
    assert (tmp_path / "a" / "_originals" / "video" / ".plexignore").read_text() == "*\n"


def test_a_backup_is_never_overwritten(db, tmp_path):
    src = str(tmp_path / "movie.mp4")
    first = originals.back_up(db, "video", _file(tmp_path / "movie.mp4", b"one"))
    second = originals.back_up(db, "video", _file(tmp_path / "movie.mp4", b"two!"))
    assert first.backup_path != second.backup_path
    assert second.original_path == src
    with open(first.backup_path, "rb") as fh:
        assert fh.read() == b"one"


def test_a_record_whose_backup_is_gone_does_not_block_the_next_one(db, tmp_path):
    first = originals.back_up(db, "video", _file(tmp_path / "movie.mp4", b"one"))
    shutil.rmtree(tmp_path / "_originals")
    second = originals.back_up(db, "video", _file(tmp_path / "movie.mp4", b"two!"))
    third = originals.back_up(db, "video", _file(tmp_path / "movie.mp4", b"three"))
    assert len({first.backup_path, second.backup_path, third.backup_path}) == 3
    with open(second.backup_path, "rb") as fh:
        assert fh.read() == b"two!"
    assert originals.restore(db, third).path == str(tmp_path / "movie.mp4")


def test_restore_puts_it_back_and_tidies_up(db, tmp_path):
    src = _file(tmp_path / "movie.mp4")
    rec = originals.back_up(db, "video", src)
    done = originals.restore(db, rec)
    assert done.path == src
    assert open(src, "rb").read() == b"original"
    assert not (tmp_path / "_originals").exists()
    assert db.query(Backup).count() == 0


def test_restore_replaces_the_unchanged_result_even_with_another_name(db, tmp_path):
    rec = originals.back_up(db, "video", _file(tmp_path / "clip.webm"))
    result = _file(tmp_path / "clip.mkv", b"smaller")
    originals.set_result(db, rec, result)
    done = originals.restore(db, rec)
    assert done.removed_result == result
    assert not os.path.exists(result)
    assert os.path.exists(tmp_path / "clip.webm")


def test_a_changed_result_elsewhere_is_left_alone(db, tmp_path):
    rec = originals.back_up(db, "video", _file(tmp_path / "clip.webm"))
    result = _file(tmp_path / "clip.mkv", b"smaller")
    originals.set_result(db, rec, result)
    _file(tmp_path / "clip.mkv", b"edited since")
    done = originals.restore(db, rec)
    assert done.removed_result is None
    assert open(result, "rb").read() == b"edited since"


def test_a_taken_name_refuses_and_offers_the_next_number(db, tmp_path):
    src = str(tmp_path / "beach.mp4")
    rec = originals.back_up(db, "video", _file(tmp_path / "beach.mp4"))
    _file(tmp_path / "beach.mp4", b"a different video")
    _file(tmp_path / "beach (1).mp4", b"also taken")
    with pytest.raises(originals.NameTaken) as taken:
        originals.restore(db, rec)
    assert taken.value.suggestion == "beach (2).mp4"
    assert os.path.exists(rec.backup_path)
    assert open(src, "rb").read() == b"a different video"

    done = originals.restore(db, rec, numbered=True)
    assert done.path == str(tmp_path / "beach (2).mp4")
    assert open(src, "rb").read() == b"a different video"


def test_a_live_photo_clip_goes_and_comes_back_with_its_photo(db, tmp_path):
    photo = _file(tmp_path / "IMG.HEIC", b"photo")
    clip = _file(tmp_path / "IMG.MOV", b"clip")
    rec = originals.back_up(db, "image", photo, clip_path=clip)
    assert rec.clip_backup_path == str(tmp_path / "_originals" / "image" / "IMG.MOV")
    _file(tmp_path / "IMG.MOV", b"another clip")
    with pytest.raises(originals.NameTaken) as taken:
        originals.restore(db, rec)
    assert taken.value.suggestion == "IMG (1).HEIC"
    done = originals.restore(db, rec, numbered=True)
    assert done.path == str(tmp_path / "IMG (1).HEIC")
    assert done.clip_path == str(tmp_path / "IMG (1).MOV")
    assert open(done.clip_path, "rb").read() == b"clip"


def test_a_backup_changed_outside_is_not_restored(db, tmp_path):
    rec = originals.back_up(db, "video", _file(tmp_path / "movie.mp4"))
    with open(rec.backup_path, "wb") as fh:
        fh.write(b"cut")
    with pytest.raises(originals.Changed):
        originals.restore(db, rec)
    assert not os.path.exists(rec.original_path)


def test_a_missing_backup_says_so_and_can_be_cleared(db, tmp_path):
    rec = originals.back_up(db, "video", _file(tmp_path / "movie.mp4"))
    os.remove(rec.backup_path)
    with pytest.raises(originals.Missing):
        originals.restore(db, rec)
    assert originals.delete(db, rec) == 0
    assert db.query(Backup).count() == 0


def test_delete_removes_the_files_and_the_record(db, tmp_path):
    photo = _file(tmp_path / "IMG.HEIC", b"photo")
    rec = originals.back_up(db, "image", photo, clip_path=_file(tmp_path / "IMG.MOV", b"clip"))
    assert originals.delete(db, rec) == len(b"photo") + len(b"clip")
    assert not (tmp_path / "_originals").exists()


def test_listing_is_by_kind_and_folder_and_finds_unrecorded_files(db, tmp_path):
    inside = originals.back_up(db, "video", _file(tmp_path / "lib" / "sub" / "a.mp4"))
    originals.back_up(db, "video", _file(tmp_path / "lib2" / "b.mp4"))
    originals.back_up(db, "audio", _file(tmp_path / "lib" / "c.mp3"))
    stray = _file(tmp_path / "lib" / "sub" / "_originals" / "video" / "stray.mp4")
    lib = str(tmp_path / "lib")
    assert [r.id for r in originals.under(db, "video", lib)] == [inside.id]
    assert originals.unrecorded(db, "video", lib) == [stray]


def test_recover_finishes_or_drops_an_interrupted_back_up(db, tmp_path):
    moved = originals.back_up(db, "video", _file(tmp_path / "moved.mp4"))
    never = originals.back_up(db, "video", _file(tmp_path / "never.mp4"))
    os.rename(never.backup_path, never.original_path)
    moved.state = never.state = "pending"
    db.commit()
    originals.recover(db)
    assert [(r.original_path, r.state) for r in db.query(Backup)] == [(moved.original_path, "done")]


def test_a_failed_move_leaves_the_file_and_no_record(db, tmp_path, monkeypatch):
    src = _file(tmp_path / "movie.mp4")

    def refuse(*_a):
        raise PermissionError("read-only")

    monkeypatch.setattr(originals.shutil, "move", refuse)
    with pytest.raises(PermissionError):
        originals.back_up(db, "video", src)
    assert os.path.exists(src)
    assert db.query(Backup).count() == 0


def test_an_aside_records_the_result_or_undoes_itself(fs_db, tmp_path):
    src = _file(tmp_path / "movie.mp4")
    aside = originals.keep_aside(fs_db, "video", src)
    assert not os.path.exists(src)
    aside.undo()
    assert os.path.exists(src)
    with fs_db() as s:
        assert s.query(Backup).count() == 0

    aside = originals.keep_aside(fs_db, "video", src)
    result = _file(tmp_path / "movie.mkv", b"smaller")
    aside.done(result)
    with fs_db() as s:
        rec = s.query(Backup).one()
        assert (rec.result_path, rec.result_size) == (result, len(b"smaller"))
