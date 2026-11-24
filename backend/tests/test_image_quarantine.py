import os
import shutil

import pytest
from sqlalchemy.orm import sessionmaker

from app.models.image import ImageDetection, ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.services import image_quarantine as iq
from app.services import image_scanner
from app.services.live_photo import ClipInfo


@pytest.fixture
def db(engine):
    s = sessionmaker(bind=engine)()
    yield s
    s.close()


@pytest.fixture
def row(db, tmp_path):
    lib = ImageLibrary(name="L", path=str(tmp_path))
    db.add(lib)
    db.commit()
    p = tmp_path / "a.jpg"
    p.write_bytes(b"orig")
    r = ImageFile(library_id=lib.id, path=str(p), filename="a.jpg", extension=".jpg", size=4)
    db.add(r)
    db.commit()
    return r


def test_move_to_quarantine_moves_file_and_marks_row(db, row, tmp_path):
    dest = iq.move_to_quarantine(row)
    db.commit()
    assert dest == str(tmp_path / "_quarantine" / "a.jpg")
    assert not (tmp_path / "a.jpg").exists()
    assert (tmp_path / "_quarantine" / "a.jpg").read_bytes() == b"orig"
    assert row.path == dest and row.status == ImageStatus.QUARANTINED
    assert row.filename == "a.jpg"  # restore puts it back under the original name


def test_move_to_quarantine_never_overwrites_an_earlier_quarantined_file(db, row, tmp_path):
    (tmp_path / "_quarantine").mkdir()
    (tmp_path / "_quarantine" / "a.jpg").write_bytes(b"older")
    dest = iq.move_to_quarantine(row)
    assert (tmp_path / "_quarantine" / "a.jpg").read_bytes() == b"older"
    assert dest != str(tmp_path / "_quarantine" / "a.jpg")
    assert open(dest, "rb").read() == b"orig"
    assert row.filename == "a.jpg"


def test_forget_image_row_removes_row_detections_and_thumbnail(db, row, tmp_path, monkeypatch):
    monkeypatch.setattr(image_scanner, "THUMBNAIL_DIR", str(tmp_path / "thumbs"))
    os.makedirs(tmp_path / "thumbs")
    (tmp_path / "thumbs" / f"{row.id}.jpg").write_bytes(b"t")
    db.add(ImageDetection(image_id=row.id, label="x", confidence=0.5))
    db.commit()
    rid = row.id

    iq.forget_image_row(db, row)
    db.commit()

    assert db.get(ImageFile, rid) is None
    assert db.query(ImageDetection).filter_by(image_id=rid).count() == 0
    assert not (tmp_path / "thumbs" / f"{rid}.jpg").exists()
    assert (tmp_path / "a.jpg").exists()  # the file itself is the caller's business


def _clip(path, data=b"clip", shared=False):
    path.write_bytes(data)
    return ClipInfo(path=str(path), size=len(data), shared=shared)


def test_quarantine_moves_clip_with_photo(db, row, tmp_path):
    clip = _clip(tmp_path / "a.mov")
    dest = iq.move_to_quarantine(row, clip)
    assert dest == str(tmp_path / "_quarantine" / "a.jpg")
    assert (tmp_path / "_quarantine" / "a.mov").read_bytes() == b"clip"
    assert not (tmp_path / "a.mov").exists() and not (tmp_path / "a.jpg").exists()
    assert row.status == ImageStatus.QUARANTINED


def test_quarantine_clip_name_taken_renames_both(db, row, tmp_path):
    (tmp_path / "_quarantine").mkdir()
    (tmp_path / "_quarantine" / "a.mov").write_bytes(b"older")
    clip = _clip(tmp_path / "a.mov")
    dest = iq.move_to_quarantine(row, clip)
    assert dest == str(tmp_path / "_quarantine" / f"a_{row.id}.jpg")
    assert (tmp_path / "_quarantine" / f"a_{row.id}.mov").read_bytes() == b"clip"
    assert (tmp_path / "_quarantine" / "a.mov").read_bytes() == b"older"
    assert row.filename == "a.jpg"


def test_quarantine_failure_of_clip_move_restores_photo(db, row, tmp_path, monkeypatch):
    clip = _clip(tmp_path / "a.mov")
    real_move = shutil.move

    def flaky(src, dst):
        if str(src) == clip.path:
            raise OSError("boom")
        return real_move(src, dst)

    monkeypatch.setattr(shutil, "move", flaky)
    with pytest.raises(OSError):
        iq.move_to_quarantine(row, clip)
    assert (tmp_path / "a.jpg").read_bytes() == b"orig"
    assert (tmp_path / "a.mov").exists()
    assert row.path == str(tmp_path / "a.jpg") and row.status != ImageStatus.QUARANTINED


def test_shared_clip_stays_put(db, row, tmp_path):
    clip = _clip(tmp_path / "a.mov", shared=True)
    iq.move_to_quarantine(row, clip)
    assert (tmp_path / "a.mov").exists()
    assert not (tmp_path / "_quarantine" / "a.mov").exists()


def test_quarantine_without_clip_is_unchanged(db, row, tmp_path):
    (tmp_path / "a.mov").write_bytes(b"clip")
    dest = iq.move_to_quarantine(row)
    assert dest == str(tmp_path / "_quarantine" / "a.jpg")
    assert (tmp_path / "a.mov").exists()


def test_restore_moves_clip_back(db, row, tmp_path):
    _clip(tmp_path / "a.mov")
    iq.move_to_quarantine(row, ClipInfo(str(tmp_path / "a.mov"), 4, False))
    q_clip = ClipInfo(str(tmp_path / "_quarantine" / "a.mov"), 4, True)  # shared is ignored
    path, clip_bytes = iq.restore_from_quarantine(row, q_clip)
    assert path == str(tmp_path / "a.jpg") and row.path == path
    assert row.status == ImageStatus.SCANNED
    assert clip_bytes == 4
    assert (tmp_path / "a.mov").read_bytes() == b"clip"
    assert not (tmp_path / "_quarantine" / "a.mov").exists()


def test_restore_without_clip_returns_zero(db, row, tmp_path):
    iq.move_to_quarantine(row)
    path, clip_bytes = iq.restore_from_quarantine(row)
    assert path == str(tmp_path / "a.jpg") and clip_bytes == 0


def test_restore_conflict_on_clip_name_moves_nothing(db, row, tmp_path):
    _clip(tmp_path / "a.mov")
    iq.move_to_quarantine(row, ClipInfo(str(tmp_path / "a.mov"), 4, False))
    (tmp_path / "a.mov").write_bytes(b"live")
    q_clip = ClipInfo(str(tmp_path / "_quarantine" / "a.mov"), 4, False)
    with pytest.raises(iq.RestoreConflict) as exc:
        iq.restore_from_quarantine(row, q_clip)
    assert exc.value.name == "a.mov"
    assert (tmp_path / "_quarantine" / "a.jpg").exists()
    assert (tmp_path / "_quarantine" / "a.mov").exists()
    assert (tmp_path / "a.mov").read_bytes() == b"live"
    assert row.status == ImageStatus.QUARANTINED


def test_restore_conflict_on_photo_name(db, row, tmp_path):
    iq.move_to_quarantine(row)
    (tmp_path / "a.jpg").write_bytes(b"live")
    with pytest.raises(iq.RestoreConflict) as exc:
        iq.restore_from_quarantine(row)
    assert exc.value.name == "a.jpg"


def test_delete_image_files_removes_clip(db, row, tmp_path):
    clip = _clip(tmp_path / "a.mov")
    assert iq.delete_image_files(row, clip) == 4
    assert not (tmp_path / "a.jpg").exists() and not (tmp_path / "a.mov").exists()


def test_delete_leaves_shared_clip(db, row, tmp_path):
    clip = _clip(tmp_path / "a.mov", shared=True)
    assert iq.delete_image_files(row, clip) == 0
    assert not (tmp_path / "a.jpg").exists() and (tmp_path / "a.mov").exists()


def test_delete_without_clip_or_photo(db, row, tmp_path):
    os.remove(row.path)
    assert iq.delete_image_files(row, None) == 0


def _fail_move_of(monkeypatch, *names):
    """Make shutil.move raise OSError when the source's basename is one of `names`."""
    real_move = shutil.move

    def flaky(src, dst):
        if os.path.basename(str(src)) in names:
            raise OSError(f"boom {os.path.basename(str(src))}")
        return real_move(src, dst)

    monkeypatch.setattr(shutil, "move", flaky)


def test_failing_rollback_does_not_mask_the_original_error(db, row, tmp_path, monkeypatch, caplog):
    clip = _clip(tmp_path / "a.mov")
    real_move = shutil.move

    def flaky(src, dst):
        if str(src) == clip.path:
            raise OSError("clip boom")
        if os.path.dirname(str(src)).endswith("_quarantine"):  # the put-back of the photo
            raise OSError("rollback boom")
        return real_move(src, dst)

    monkeypatch.setattr(shutil, "move", flaky)
    with pytest.raises(OSError, match="clip boom"):
        iq.move_to_quarantine(row, clip)
    assert "Could not put" in caplog.text


def test_restore_puts_photo_back_when_the_clip_move_fails(db, row, tmp_path, monkeypatch):
    _clip(tmp_path / "a.mov")
    iq.move_to_quarantine(row, ClipInfo(str(tmp_path / "a.mov"), 4, False))
    q_clip = ClipInfo(str(tmp_path / "_quarantine" / "a.mov"), 4, False)
    quarantined_path = row.path
    _fail_move_of(monkeypatch, "a.mov")
    with pytest.raises(OSError, match="boom a.mov"):
        iq.restore_from_quarantine(row, q_clip)
    assert (tmp_path / "_quarantine" / "a.jpg").exists()
    assert (tmp_path / "_quarantine" / "a.mov").exists()
    assert not (tmp_path / "a.jpg").exists()
    assert row.path == quarantined_path and row.status == ImageStatus.QUARANTINED


def test_case_differing_stem_round_trips(db, row, tmp_path):
    photo = tmp_path / "IMG_1.HEIC"
    photo.write_bytes(b"heic")
    row.path, row.filename = str(photo), "IMG_1.HEIC"
    (tmp_path / "a.jpg").unlink()
    clip = _clip(tmp_path / "img_1.MOV")
    iq.move_to_quarantine(row, clip)
    q = tmp_path / "_quarantine"
    assert sorted(os.listdir(q)) == ["IMG_1.HEIC", "IMG_1.MOV"]
    _, clip_bytes = iq.restore_from_quarantine(row, ClipInfo(str(q / "IMG_1.MOV"), 4, False))
    assert clip_bytes == 4
    assert sorted(p for p in os.listdir(tmp_path) if p != "_quarantine") == [
        "IMG_1.HEIC",
        "IMG_1.MOV",
    ]


def test_quarantine_with_a_clip_that_vanished_puts_the_photo_back(db, row, tmp_path):
    ghost = ClipInfo(str(tmp_path / "a.mov"), 4, False)  # never created
    with pytest.raises(OSError):
        iq.move_to_quarantine(row, ghost)
    assert (tmp_path / "a.jpg").read_bytes() == b"orig"
    assert row.path == str(tmp_path / "a.jpg") and row.status != ImageStatus.QUARANTINED


def test_restore_with_a_clip_that_vanished_puts_the_photo_back(db, row, tmp_path):
    iq.move_to_quarantine(row)
    ghost = ClipInfo(str(tmp_path / "_quarantine" / "a.mov"), 4, False)
    with pytest.raises(OSError):
        iq.restore_from_quarantine(row, ghost)
    assert (tmp_path / "_quarantine" / "a.jpg").exists() and not (tmp_path / "a.jpg").exists()
    assert row.status == ImageStatus.QUARANTINED
