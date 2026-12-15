import json
import os

from PIL import Image

from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobType
from app.models.library_folder import LibraryFolder
from app.services import image_scanner, live_photo
from app.services.catalogue import rows_for
from app.services.library_folders import attach_folder

_ORIENTATION = 0x0112


def _jpeg(path, size=(40, 20), orientation=None):
    img = Image.new("RGB", size, "red")
    exif = Image.Exif()
    if orientation:
        exif[_ORIENTATION] = orientation
    img.save(path, "JPEG", exif=exif)
    return str(path)


def _fake_exiftool(monkeypatch, ids):
    def run(cmd):
        entries = []
        for arg in cmd[cmd.index("--") + 1 :]:
            entry = {"SourceFile": arg}
            ident = ids.get(os.path.basename(arg))
            if ident:
                group = "Keys" if arg.lower().endswith(".mov") else "Apple"
                entry[f"{group}:ContentIdentifier"] = ident
            entries.append(entry)
        return json.dumps(entries)

    monkeypatch.setattr(live_photo, "_run", run)


def _scan(fs_db, root):
    with fs_db() as db:
        lib = ImageLibrary(name="pics", path=str(root))
        db.add(lib)
        db.commit()
        attach_folder(db, lib)
        job = Job(type=JobType.IMAGE_SCAN, library_id=lib.id)
        db.add(job)
        db.commit()
        ids = (lib.id, job.id)
    image_scanner.scan_image_library(*ids, run_phash=False, run_nudenet=False)
    return ids[0]


def _by_name(fs_db, lib_id):
    with fs_db() as db:
        return {i.filename: i for i in db.query(ImageFile).filter(ImageFile.library_id == lib_id)}


def test_scan_stores_orientation_and_catalogue_swaps_size(fs_db, tmp_path, monkeypatch):
    _fake_exiftool(monkeypatch, {})
    _jpeg(tmp_path / "turned.jpg", orientation=6)
    _jpeg(tmp_path / "upright.jpg")
    lib_id = _scan(fs_db, tmp_path)

    rows = _by_name(fs_db, lib_id)
    assert rows["turned.jpg"].orientation == 6
    assert (rows["turned.jpg"].width, rows["turned.jpg"].height) == (40, 20)
    assert rows["upright.jpg"].orientation is None

    with fs_db() as db:
        folder = db.query(LibraryFolder).one()
        shown = {r["name"]: r for r in rows_for(db, folder, "image")}
    assert (shown["turned.jpg"]["width"], shown["turned.jpg"]["height"]) == (20, 40)
    assert shown["turned.jpg"]["orientation"] == 6
    assert (shown["upright.jpg"]["width"], shown["upright.jpg"]["height"]) == (40, 20)
    assert "orientation" not in shown["upright.jpg"]


def test_scan_pairs_same_named_clip_and_rescan_is_idempotent(fs_db, tmp_path, monkeypatch):
    _jpeg(tmp_path / "IMG_1.jpg")
    _jpeg(tmp_path / "IMG_2.jpg")
    (tmp_path / "IMG_1.MOV").write_bytes(b"clip")
    _fake_exiftool(monkeypatch, {"IMG_1.jpg": "A", "IMG_1.MOV": "A"})
    lib_id = _scan(fs_db, tmp_path)

    rows = _by_name(fs_db, lib_id)
    assert rows["IMG_1.jpg"].live_clip == str(tmp_path / "IMG_1.MOV")
    assert rows["IMG_2.jpg"].live_clip is None

    with fs_db() as db:
        folder = db.query(LibraryFolder).one()
        shown = {r["name"]: r for r in rows_for(db, folder, "image")}
    assert shown["IMG_1.jpg"]["live_clip"] == "IMG_1.MOV"
    assert "live_clip" not in shown["IMG_2.jpg"]

    with fs_db() as db:
        job = Job(type=JobType.IMAGE_SCAN, library_id=lib_id)
        db.add(job)
        db.commit()
        job_id = job.id
    image_scanner.scan_image_library(lib_id, job_id, run_phash=False, run_nudenet=False)
    again = _by_name(fs_db, lib_id)
    assert again["IMG_1.jpg"].live_clip == rows["IMG_1.jpg"].live_clip
    assert again["IMG_1.jpg"].id == rows["IMG_1.jpg"].id
    assert len(again) == 2


def test_heic_arrives_upright_so_nothing_is_swapped(fs_db, tmp_path, monkeypatch):
    from tests.image_samples import make_heic

    _fake_exiftool(monkeypatch, {})
    make_heic(tmp_path / "h.heic", orientation=6)
    row = _by_name(fs_db, _scan(fs_db, tmp_path))["h.heic"]
    assert row.orientation == 1
    assert (row.width, row.height) == (20, 40)
