import os
import tempfile
from datetime import UTC, datetime

from PIL import Image

from app.models.image import ImageDetection, ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.schemas import ImageScanRequest


def test_image_library_model(db):
    lib = ImageLibrary(name="My Photos", path="/media/photos")
    db.add(lib)
    db.commit()
    db.refresh(lib)
    assert lib.id is not None
    assert lib.name == "My Photos"
    assert lib.last_scanned_at is None


def test_image_model(db):
    lib = ImageLibrary(name="Test", path="/tmp/test-photos")
    db.add(lib)
    db.commit()

    img = ImageFile(
        library_id=lib.id,
        path="/tmp/test-photos/a.jpg",
        filename="a.jpg",
        extension="jpg",
        size=102400,
        width=1920,
        height=1080,
        status=ImageStatus.PENDING,
    )
    db.add(img)
    db.commit()
    db.refresh(img)
    assert img.id is not None
    assert img.phash is None
    assert img.clip_embedding is None


def test_image_detection_model(db):
    lib = ImageLibrary(name="Test2", path="/tmp/test-photos2")
    db.add(lib)
    db.commit()
    img = ImageFile(
        library_id=lib.id,
        path="/tmp/test-photos2/b.jpg",
        filename="b.jpg",
        extension="jpg",
        size=0,
        status=ImageStatus.SCANNED,
    )
    db.add(img)
    db.commit()
    det = ImageDetection(
        image_id=img.id, label="FEMALE_BREAST_EXPOSED", confidence=0.91, bbox_json="[10,20,100,80]"
    )
    db.add(det)
    db.commit()
    db.refresh(det)
    assert det.id is not None
    assert det.confidence == 0.91


def test_image_schemas():
    req = ImageScanRequest(run_phash=True, run_nudenet=False)
    assert req.run_nudenet is False
    assert req.run_phash is True


def _make_library_with_images(db):
    from app.models.image_library import ImageLibrary

    tmpdir = tempfile.mkdtemp()
    for name in ["a.jpg", "b.png"]:
        img = Image.new("RGB", (10, 10), color=(100, 100, 100))
        img.save(os.path.join(tmpdir, name))
    os.makedirs(os.path.join(tmpdir, "_quarantine"))
    img2 = Image.new("RGB", (10, 10))
    img2.save(os.path.join(tmpdir, "_quarantine", "hidden.jpg"))

    lib = ImageLibrary(name="Scan Test", path=tmpdir)
    db.add(lib)
    db.commit()
    db.refresh(lib)
    return lib, tmpdir


def test_collect_image_paths_excludes_underscore(db):
    from app.services.image_scanner import collect_image_paths

    lib, tmpdir = _make_library_with_images(db)
    paths = collect_image_paths(tmpdir)
    assert all("_quarantine" not in p for p in paths)
    assert len(paths) == 2


def test_generate_thumbnail(db):
    from app.services.image_scanner import generate_thumbnail

    tmpdir = tempfile.mkdtemp()
    img = Image.new("RGB", (800, 600), color=(50, 100, 200))
    src = os.path.join(tmpdir, "test.jpg")
    img.save(src)
    thumb_dir = tempfile.mkdtemp()
    out = os.path.join(thumb_dir, "1.jpg")
    generate_thumbnail(src, out)
    assert os.path.exists(out)
    thumb = Image.open(out)
    assert thumb.width <= 400


# --- every embedded creation date -------------------------------------------


def _utc(*args) -> float:
    return datetime(*args, tzinfo=UTC).timestamp()


def _exif(**ifds) -> Image.Exif:
    """EXIF with `exif_ifd` tags (0x9003 ...) and `ifd0` tags (0x0132 ...) from dicts."""
    exif = Image.Exif()
    for tag, value in ifds.get("ifd0", {}).items():
        exif[tag] = value
    for tag, value in ifds.get("exif_ifd", {}).items():
        exif.get_ifd(0x8769)[tag] = value
    return exif


def _jpeg(tmp_path, name="a.jpg", exif=None, **save):
    path = str(tmp_path / name)
    kwargs = dict(save)
    if exif is not None:
        kwargs["exif"] = exif.tobytes()
    Image.new("RGB", (8, 8), (9, 9, 9)).save(path, format="JPEG", **kwargs)
    return path


def _date_of(path) -> float | None:
    from app.services.image_exif import read_exif

    with Image.open(path) as img:
        return read_exif(img).date


def test_exif_date_time_original_is_read(tmp_path):
    p = _jpeg(tmp_path, exif=_exif(exif_ifd={0x9003: "2019:03:04 05:06:07"}))
    assert _date_of(p) == _utc(2019, 3, 4, 5, 6, 7)


def test_exif_date_time_digitized_alone_is_read(tmp_path):
    p = _jpeg(tmp_path, exif=_exif(exif_ifd={0x9004: "2018:01:02 03:04:05"}))
    assert _date_of(p) == _utc(2018, 1, 2, 3, 4, 5)


def test_oldest_of_original_and_digitized_wins(tmp_path):
    p = _jpeg(
        tmp_path,
        exif=_exif(exif_ifd={0x9003: "2019:03:04 05:06:07", 0x9004: "2017:01:01 00:00:00"}),
    )
    assert _date_of(p) == _utc(2017, 1, 1)


def test_the_modify_date_is_used_only_when_no_creation_date_exists(tmp_path):
    only_modify = _jpeg(tmp_path, "m.jpg", exif=_exif(ifd0={0x0132: "2019:03:04 05:06:07"}))
    assert _date_of(only_modify) == _utc(2019, 3, 4, 5, 6, 7)
    both = _jpeg(
        tmp_path,
        "b.jpg",
        exif=_exif(ifd0={0x0132: "2001:01:01 00:00:00"}, exif_ifd={0x9003: "2019:03:04 05:06:07"}),
    )
    assert _date_of(both) == _utc(2019, 3, 4, 5, 6, 7)


def test_a_zeroed_exif_date_is_junk(tmp_path):
    p = _jpeg(tmp_path, exif=_exif(exif_ifd={0x9003: "0000:00:00 00:00:00"}))
    assert _date_of(p) is None


def test_a_jpeg_with_no_dates_has_none(tmp_path):
    assert _date_of(_jpeg(tmp_path)) is None


def test_an_icc_profile_date_is_never_a_content_date(tmp_path):
    from PIL import ImageCms

    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    assert _date_of(_jpeg(tmp_path, icc_profile=icc)) is None


def test_xmp_create_date_is_read(tmp_path):
    xmp = (
        b'<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description '
        b'xmp:CreateDate="2019-03-04T05:06:07"/></rdf:RDF></x:xmpmeta>'
    )
    assert _date_of(_jpeg(tmp_path, xmp=xmp)) == _utc(2019, 3, 4, 5, 6, 7)


def test_png_creation_time_text_is_read(tmp_path):
    from PIL.PngImagePlugin import PngInfo

    info = PngInfo()
    info.add_text("Creation Time", "2019-03-04T05:06:07")
    path = str(tmp_path / "a.png")
    Image.new("RGB", (8, 8)).save(path, pnginfo=info)
    assert _date_of(path) == _utc(2019, 3, 4, 5, 6, 7)


def test_iptc_date_created_is_read(tmp_path):
    path = _jpeg(tmp_path)
    record = b"\x1c\x02\x37\x00\x08" + b"20190304"  # record 2, dataset 55 (DateCreated)
    irb = b"8BIM\x04\x04\x00\x00" + len(record).to_bytes(4, "big") + record
    segment = b"Photoshop 3.0\x00" + irb
    app13 = b"\xff\xed" + (len(segment) + 2).to_bytes(2, "big") + segment
    with open(path, "rb") as fh:
        data = fh.read()
    with open(path, "wb") as fh:
        fh.write(data[:2] + app13 + data[2:])
    assert _date_of(path) == _utc(2019, 3, 4, 12)


def test_a_malformed_iptc_block_never_stops_the_other_dates_being_read(tmp_path):
    path = _jpeg(tmp_path, exif=_exif(exif_ifd={0x9003: "2019:03:04 05:06:07"}))
    record = b"\x1c\x02\x37\xff\xff" + b"20190304"  # a dataset whose length runs past the block
    irb = b"8BIM\x04\x04\x00\x00" + len(record).to_bytes(4, "big") + record
    segment = b"Photoshop 3.0\x00" + irb
    app13 = b"\xff\xed" + (len(segment) + 2).to_bytes(2, "big") + segment
    with open(path, "rb") as fh:
        data = fh.read()
    with open(path, "wb") as fh:
        fh.write(data[:2] + app13 + data[2:])
    assert _date_of(path) == _utc(2019, 3, 4, 5, 6, 7)


def test_a_garbage_iptc_resource_does_not_fail_the_whole_read(tmp_path):
    path = _jpeg(tmp_path)
    record = b"not an iptc block at all"
    irb = b"8BIM\x04\x04\x00\x00" + len(record).to_bytes(4, "big") + record
    segment = b"Photoshop 3.0\x00" + irb
    app13 = b"\xff\xed" + (len(segment) + 2).to_bytes(2, "big") + segment
    with open(path, "rb") as fh:
        data = fh.read()
    with open(path, "wb") as fh:
        fh.write(data[:2] + app13 + data[2:])
    assert _date_of(path) is None
