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
