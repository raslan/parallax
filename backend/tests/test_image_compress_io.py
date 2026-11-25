import os
import shutil

import pytest
from PIL import Image, ImageCms, ImageOps

from app.services import exiftool_run
from app.services import image_compress_io as cio
from app.services.image_compress_plan import capped_size
from app.services.upscale_image_io import UnsupportedImage

_SAMPLES = os.path.join(os.path.dirname(__file__), "..", "..", "docs", "test_files")


def _noisy(size=(120, 80)) -> Image.Image:
    return Image.effect_noise(size, 60).convert("RGB")


def _kind(path) -> str:
    with Image.open(path) as im:
        return im.format


@pytest.mark.parametrize("fmt,kind", [("jpeg", "JPEG"), ("webp", "WEBP"), ("png", "PNG")])
def test_formats(tmp_path, fmt, kind):
    src = tmp_path / "a.jpg"
    _noisy().save(src)
    out = tmp_path / "out.tmp"
    assert cio.encode_image(str(src), str(out), fmt, 80, None, False) == (120, 80)
    assert _kind(out) == kind


@pytest.mark.parametrize("fmt", ["jpeg", "webp"])
def test_lower_quality_is_smaller(tmp_path, fmt):
    src = tmp_path / "a.png"
    _noisy((200, 200)).save(src)
    hi, _ = cio.encode_to_bytes(str(src), fmt, 95, None, False)
    lo, _ = cio.encode_to_bytes(str(src), fmt, 20, None, False)
    assert lo < hi


def test_png_ignores_quality(tmp_path):
    src = tmp_path / "a.jpg"
    _noisy().save(src)
    assert cio.encode_to_bytes(str(src), "png", 10, None, False) == cio.encode_to_bytes(
        str(src), "png", 95, None, False
    )


def test_webp_is_lossy(tmp_path):
    src = tmp_path / "a.png"
    img = _noisy((100, 100))
    img.save(src)
    out = tmp_path / "o.tmp"
    cio.encode_image(str(src), str(out), "webp", 30, None, False)
    with Image.open(out) as im:
        assert im.convert("RGB").tobytes() != img.tobytes()


def test_same_keeps_source_format(tmp_path):
    src = tmp_path / "a.png"
    _noisy().save(src)
    out = tmp_path / "o.tmp"
    cio.encode_image(str(src), str(out), "same", 80, None, False)
    assert _kind(out) == "PNG"


def test_alpha_png_to_jpeg_flattens_on_white(tmp_path):
    src = tmp_path / "a.png"
    Image.new("RGBA", (20, 20), (255, 0, 0, 0)).save(src)
    out = tmp_path / "o.tmp"
    cio.encode_image(str(src), str(out), "jpeg", 90, None, False)
    with Image.open(out) as im:
        assert min(im.getpixel((10, 10))) > 240


def test_alpha_kept_for_png_and_webp(tmp_path):
    src = tmp_path / "a.png"
    Image.new("RGBA", (20, 20), (255, 0, 0, 0)).save(src)
    for fmt in ("png", "webp"):
        out = tmp_path / f"o_{fmt}.tmp"
        cio.encode_image(str(src), str(out), fmt, 90, None, False)
        with Image.open(out) as im:
            assert im.convert("RGBA").getpixel((10, 10))[3] == 0


def _rotated_jpeg(path):
    ex = Image.Exif()
    ex[0x0112] = 6
    Image.new("RGB", (40, 20), (200, 10, 10)).save(path, exif=ex.tobytes())


@pytest.mark.parametrize("strip", [False, True])
def test_orientation_baked_once(tmp_path, strip):
    src = tmp_path / "r.jpg"
    _rotated_jpeg(src)
    out = tmp_path / "o.tmp"
    assert cio.encode_image(str(src), str(out), "jpeg", 80, None, strip) == (20, 40)
    with Image.open(out) as im:
        assert ImageOps.exif_transpose(im).size == (20, 40)


def _profile() -> bytes:
    return ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()


def test_strip_drops_exif_keeps_icc(tmp_path):
    src = tmp_path / "g.jpg"
    ex = Image.Exif()
    ex[0x010F] = "ACME"
    ex.get_ifd(0x8825)[1] = "N"  # GPS latitude ref
    icc = _profile()
    Image.new("RGB", (30, 30), (1, 2, 3)).save(src, exif=ex.tobytes(), icc_profile=icc)

    kept = tmp_path / "k.tmp"
    cio.encode_image(str(src), str(kept), "jpeg", 80, None, False)
    with Image.open(kept) as im:
        assert im.getexif().get(0x010F) == "ACME"

    out = tmp_path / "s.tmp"
    cio.encode_image(str(src), str(out), "jpeg", 80, None, True)
    with Image.open(out) as im:
        assert "exif" not in im.info
        assert not im.getexif().get_ifd(0x8825)
        assert im.info.get("icc_profile") == icc


@pytest.mark.parametrize("size,cap", [((200, 100), 50), ((100, 200), 50), ((90, 60), 100)])
def test_cap_gives_capped_size(tmp_path, size, cap):
    src = tmp_path / "a.jpg"
    _noisy(size).save(src)
    out = tmp_path / "o.tmp"
    got = cio.encode_image(str(src), str(out), "jpeg", 80, cap, False)
    assert got == capped_size(*size, cap)
    with Image.open(out) as im:
        assert im.size == got


def test_animated_raises(tmp_path):
    src = tmp_path / "a.gif"
    frames = [Image.new("P", (10, 10), i) for i in (0, 1)]
    frames[0].save(src, save_all=True, append_images=frames[1:])
    with pytest.raises(UnsupportedImage):
        cio.encode_image(str(src), str(tmp_path / "o.tmp"), "jpeg", 80, None, False)


def test_garbage_raises(tmp_path):
    src = tmp_path / "a.jpg"
    src.write_bytes(b"nope")
    with pytest.raises(UnsupportedImage):
        cio.encode_image(str(src), str(tmp_path / "o.tmp"), "jpeg", 80, None, False)


def test_heic_comes_out_jpeg(tmp_path):
    pillow_heif = pytest.importorskip("pillow_heif")
    src = tmp_path / "a.heic"
    try:
        pillow_heif.from_pillow(_noisy((64, 64))).save(str(src))
    except Exception:
        pytest.skip("no HEIC encoder")
    out = tmp_path / "o.tmp"
    cio.encode_image(str(src), str(out), "same", 80, None, False)
    assert _kind(out) == "JPEG"


def test_bytes_matches_file(tmp_path):
    src = tmp_path / "a.jpg"
    _noisy().save(src)
    out = tmp_path / "o.tmp"
    wh = cio.encode_image(str(src), str(out), "webp", 70, 40, False)
    size, got = cio.encode_to_bytes(str(src), "webp", 70, 40, False)
    assert got == wh and size == out.stat().st_size


def _cid(path: str) -> str | None:
    raw = exiftool_run.run(["exiftool", "-s3", "-ContentIdentifier", exiftool_run.arg(path)])
    return raw.strip() if raw else None


def test_live_photo_identifier_survives_jpeg(tmp_path):
    heic = os.path.join(_SAMPLES, "live.HEIC")
    mov = os.path.join(_SAMPLES, "live.MOV")
    if not (os.path.exists(heic) and os.path.exists(mov) and shutil.which("exiftool")):
        pytest.skip("live photo sample or exiftool missing")
    want = _cid(heic)
    assert want and want == _cid(mov)
    out = tmp_path / "o.jpg"
    cio.encode_image(heic, str(out), "jpeg", 85, None, False)
    assert _cid(str(out)) == want


def test_unknown_format_is_refused(tmp_path):
    src = tmp_path / "a.jpg"
    _noisy().save(src)
    with pytest.raises(UnsupportedImage, match="unknown format"):
        cio.encode_image(str(src), str(tmp_path / "o.tmp"), "gif", 80, None, False)
    with pytest.raises(UnsupportedImage, match="unknown format"):
        cio.encode_to_bytes(str(src), "gif", 80, None, False)


def test_failed_encode_removes_the_partial_file(tmp_path, monkeypatch):
    src = tmp_path / "a.jpg"
    _noisy().save(src)
    out = tmp_path / "o.tmp"

    def failing_save(self, dest, *args, **kwargs):
        with open(dest, "wb") as f:
            f.write(b"partial")
        raise OSError("disk full")

    monkeypatch.setattr(Image.Image, "save", failing_save)
    with pytest.raises(cio.EncodeError, match="could not encode"):
        cio.encode_image(str(src), str(out), "jpeg", 80, None, False)
    assert not out.exists()
    with pytest.raises(cio.EncodeError):
        cio.encode_to_bytes(str(src), "jpeg", 80, None, False)


def test_resize_with_alpha_resizes_the_alpha_plane_too(tmp_path):
    src = tmp_path / "a.png"
    img = Image.new("RGBA", (200, 100), (255, 0, 0, 255))
    img.paste((0, 255, 0, 0), (0, 0, 100, 100))  # left half fully transparent
    img.save(src)
    out = tmp_path / "o.tmp"
    assert cio.encode_image(str(src), str(out), "png", 80, 50, False) == (100, 50)
    with Image.open(out) as im:
        assert im.format == "PNG" and im.mode == "RGBA" and im.size == (100, 50)
        assert im.getpixel((10, 25))[3] == 0
        assert im.getpixel((90, 25))[3] == 255


def test_icc_is_kept_with_strip_off_and_for_webp_and_png(tmp_path):
    src = tmp_path / "g.jpg"
    icc = _profile()
    Image.new("RGB", (30, 30), (1, 2, 3)).save(src, icc_profile=icc)
    for fmt in ("jpeg", "webp", "png"):
        out = tmp_path / f"o_{fmt}.tmp"
        cio.encode_image(str(src), str(out), fmt, 80, None, False)
        with Image.open(out) as im:
            assert im.info.get("icc_profile") == icc, fmt


@pytest.mark.parametrize(
    "mode,colour", [("P", 3), ("LA", (100, 50)), ("1", 1), ("L", 90), ("RGBA", (1, 2, 3, 200))]
)
def test_supported_input_modes_load(tmp_path, mode, colour):
    src = tmp_path / "a.png"
    Image.new(mode, (16, 16), colour).save(src)
    out = tmp_path / "o.tmp"
    assert cio.encode_image(str(src), str(out), "png", 80, None, False) == (16, 16)
    assert _kind(out) == "PNG"


def test_cmyk_is_refused_by_the_loader(tmp_path):
    src = tmp_path / "c.jpg"
    Image.new("CMYK", (16, 16), (0, 0, 0, 0)).save(src)
    with pytest.raises(UnsupportedImage, match="unsupported image mode CMYK"):
        cio.encode_image(str(src), str(tmp_path / "o.tmp"), "jpeg", 80, None, False)


def test_16_bit_grayscale_is_refused_by_the_loader(tmp_path):
    np = pytest.importorskip("numpy")
    src = tmp_path / "s.png"
    Image.fromarray(np.full((16, 16), 1000, dtype=np.uint16)).save(src)
    with pytest.raises(UnsupportedImage, match="unsupported image mode"):
        cio.encode_image(str(src), str(tmp_path / "o.tmp"), "jpeg", 80, None, False)


def test_partial_alpha_png_to_jpeg_blends_onto_white(tmp_path):
    src = tmp_path / "a.png"
    Image.new("RGBA", (20, 20), (0, 0, 0, 128)).save(src)  # half-transparent black
    out = tmp_path / "o.tmp"
    cio.encode_image(str(src), str(out), "jpeg", 95, None, False)
    with Image.open(out) as im:
        r, g, b = im.getpixel((10, 10))
    assert 100 < r < 160 and 100 < g < 160 and 100 < b < 160  # a grey blend, not black or white


def test_strip_removes_makernote_and_camera_exif(tmp_path):
    heic = os.path.join(_SAMPLES, "ordinary.HEIC")
    if not os.path.exists(heic):
        pytest.skip("ordinary.HEIC sample missing")
    out = tmp_path / "o.jpg"
    cio.encode_image(heic, str(out), "jpeg", 85, None, True)
    with Image.open(out) as im:
        assert "exif" not in im.info
    if shutil.which("exiftool"):
        tags = exiftool_run.run(
            ["exiftool", "-s", "-G1", "-Make", "-Apple:all", "-MakerNotes:all", str(out)]
        )
        assert not (tags or "").strip()


def test_plain_jpeg_keeps_camera_fields(tmp_path):
    exiftool = shutil.which("exiftool")
    cands = []
    for root, _d, files in os.walk(_SAMPLES):
        cands += [os.path.join(root, f) for f in files if f.lower().endswith((".jpg", ".jpeg"))]
    if not exiftool or not cands:
        pytest.skip("no JPEG sample or exiftool")
    src = cands[0]
    make = exiftool_run.run(["exiftool", "-s3", "-Make", exiftool_run.arg(src)])
    if not make or not make.strip():
        pytest.skip("sample has no camera fields")
    out = tmp_path / "o.jpg"
    cio.encode_image(src, str(out), "jpeg", 85, None, False)
    assert exiftool_run.run(["exiftool", "-s3", "-Make", str(out)]).strip() == make.strip()
