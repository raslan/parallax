"""HEIC, HEIF and AVIF in image libraries (RAS-161): scanning, EXIF, thumbnails, pHash."""

import io
import os
from datetime import UTC, datetime

import pytest
from PIL import Image, ImageCms

from app.services import image_analyzer, image_formats, image_scanner, organize_files
from app.services.image_exif import read_exif
from app.services.image_formats import render_jpeg
from tests.image_samples import make_avif, make_exif, make_heic

# EXIF times carry no zone; the date reader reads them as UTC so a server's own timezone never
# changes a file's date.
EXPECTED_DATE = datetime(2026, 10, 2, 9, 25, 33, tzinfo=UTC).timestamp()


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


def _jpeg_icc(data: bytes) -> bytes | None:
    with Image.open(io.BytesIO(data)) as out:
        return out.info.get("icc_profile")


def test_render_jpeg_keeps_an_rgb_profile(tmp_path):
    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    path = str(tmp_path / "a.png")
    Image.new("RGB", (8, 8)).save(path, icc_profile=icc)
    assert _jpeg_icc(render_jpeg(path)) == icc


def test_render_jpeg_drops_a_grey_profile_when_converting_to_rgb(tmp_path):
    grey_icc = bytearray(128)
    grey_icc[16:20] = b"GRAY"  # only the header's colour-space field matters here
    path = str(tmp_path / "g.png")
    Image.new("L", (8, 8)).save(path, icc_profile=bytes(grey_icc))
    out = render_jpeg(path)
    assert _jpeg_icc(out) is None
    with Image.open(io.BytesIO(out)) as img:
        assert img.mode == "RGB"


def test_render_jpeg_releases_its_slot_after_failures(tmp_path):
    bad = tmp_path / "bad.heic"
    bad.write_bytes(os.urandom(512))
    good = str(tmp_path / "ok.heic")
    make_heic(good)
    for _ in range(5):
        with pytest.raises(ValueError):
            render_jpeg(str(bad))
    assert render_jpeg(good)[:2] == b"\xff\xd8"
    # Both slots are free again. A timeout makes a leak fail here instead of hanging the suite.
    slots = image_formats._render_slots
    assert slots.acquire(timeout=1) and slots.acquire(timeout=1)
    slots.release()
    slots.release()


def test_render_jpeg_flattens_transparent_input_to_rgb(tmp_path):
    path = str(tmp_path / "a.png")
    Image.new("RGBA", (8, 8), (10, 20, 30, 0)).save(path)
    with Image.open(io.BytesIO(render_jpeg(path))) as img:
        assert img.format == "JPEG" and img.mode == "RGB"


def test_organize_details_for_heic(tmp_path):
    path = str(tmp_path / "a.heic")
    make_heic(path)
    details = organize_files.get_details([path])[path]
    assert details["width"] == 40
    assert details["height"] == 20
    assert details["codec"] == "heif"


def test_displayed_size_swaps_width_and_height_for_a_quarter_turn(tmp_path):
    path = tmp_path / "rot.jpg"
    Image.new("RGB", (40, 20), "red").save(path, "JPEG", exif=make_exif(6).tobytes())
    with Image.open(path) as img:
        assert image_formats.displayed_size(img) == (20, 40, 6)


def test_displayed_size_keeps_an_upright_image_and_reports_no_orientation(tmp_path):
    path = tmp_path / "plain.png"
    Image.new("RGB", (40, 20), "red").save(path)
    with Image.open(path) as img:
        assert image_formats.displayed_size(img) == (40, 20, None)
    upright = tmp_path / "up.jpg"
    Image.new("RGB", (40, 20), "red").save(upright, "JPEG", exif=make_exif(1).tobytes())
    with Image.open(upright) as img:
        assert image_formats.displayed_size(img) == (40, 20, 1)
