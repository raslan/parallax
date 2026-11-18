"""HEIC, HEIF and AVIF in image libraries (RAS-161): scanning, EXIF, thumbnails, pHash."""

import os
from datetime import datetime

import pytest
from PIL import Image

from app.services import image_analyzer, image_scanner, organize_files
from app.services.image_exif import read_exif
from tests.image_samples import make_avif, make_exif, make_heic

EXPECTED_DATE = datetime(2026, 10, 2, 9, 25, 33).timestamp()


def test_heic_metadata_has_exif_date_camera_and_gps(tmp_path):
    path = str(tmp_path / "a.heic")
    make_heic(path)
    meta, arr = image_scanner._load_image_for_scan(path, 64)
    assert meta["exif_camera"] == "Apple iPhone 13"
    assert meta["exif_date"] == EXPECTED_DATE
    assert meta["exif_gps"] is not None
    assert (meta["width"], meta["height"]) == (40, 20)
    assert arr is not None


def test_rotated_heic_size_matches_decoded_pixels(tmp_path):
    path = str(tmp_path / "rot.heic")
    make_heic(path, size=(40, 20), orientation=6)
    meta, arr = image_scanner._load_image_for_scan(path, 64)
    assert (meta["width"], meta["height"]) == (20, 40)
    assert (meta["width"] > meta["height"]) == (arr.shape[1] > arr.shape[0])


def test_jpeg_exif_unchanged(tmp_path):
    path = str(tmp_path / "a.jpg")
    Image.new("RGB", (40, 20)).save(path, "JPEG", exif=make_exif().tobytes())
    meta, _ = image_scanner._load_image_for_scan(path, 64)
    with Image.open(path) as img:
        fields = read_exif(img)
    assert (fields.date, fields.camera, fields.gps) == (
        meta["exif_date"],
        meta["exif_camera"],
        meta["exif_gps"],
    )
    assert fields.date == EXPECTED_DATE
    assert fields.camera == "Apple iPhone 13"
    assert fields.gps is not None
    assert image_analyzer.get_image_metadata(path)["exif_date"] == EXPECTED_DATE


def test_avif_scans_and_has_no_exif(tmp_path):
    path = str(tmp_path / "a.avif")
    make_avif(path)
    meta, arr = image_scanner._load_image_for_scan(path, 64)
    assert meta["exif_date"] is None
    assert (meta["width"], meta["height"]) == (40, 20)
    assert arr is not None


def test_collect_image_paths_finds_heic_heif_avif_any_case(tmp_path):
    for name in ("a.HEIC", "b.heif", "c.AVIF", "d.txt"):
        (tmp_path / name).write_bytes(b"x")
    found = {os.path.basename(p) for p in image_scanner.collect_image_paths(str(tmp_path))}
    assert found == {"a.HEIC", "b.heif", "c.AVIF"}


def test_heic_thumbnail_is_400px_jpeg(tmp_path):
    src, out = str(tmp_path / "big.heic"), str(tmp_path / "t" / "big.jpg")
    make_heic(src, size=(800, 600))
    image_scanner.generate_thumbnail(src, out)
    with Image.open(out) as thumb:
        assert thumb.format == "JPEG"
        assert thumb.size == (400, 300)


def test_heic_phash_is_computed(tmp_path):
    path = str(tmp_path / "a.heic")
    make_heic(path)
    assert isinstance(image_analyzer.compute_phash(path), int)


def test_corrupt_heic_is_unreadable_not_fatal(tmp_path):
    path = str(tmp_path / "bad.heic")
    (tmp_path / "bad.heic").write_bytes(os.urandom(2048))
    assert image_scanner._load_image_for_scan(path, 64) is None
    with pytest.raises(Exception):  # noqa: B017 - existing contract: the caller handles it
        image_scanner.generate_thumbnail(path, str(tmp_path / "t.jpg"))
    with pytest.raises(Exception):  # noqa: B017
        image_analyzer.get_image_metadata(path)


def test_organize_details_for_heic(tmp_path):
    path = str(tmp_path / "a.heic")
    make_heic(path)
    details = organize_files.get_details([path])[path]
    assert details["width"] == 40
    assert details["height"] == 20
    assert details["codec"] == "heif"
