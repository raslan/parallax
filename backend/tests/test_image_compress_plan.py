import pytest

from app.services import compressor, upscale_plan
from app.services import image_compress_plan as plan


@pytest.mark.parametrize(
    ("w", "h", "cap", "expected"),
    [
        (4000, 3000, 1080, (1440, 1080)),  # landscape: height is the short side
        (3000, 4000, 1080, (1080, 1440)),  # portrait: width is the short side
        (4000, 4000, 1080, (1080, 1080)),  # square
        (1000, 800, 1080, (1000, 800)),  # already small
        (1000, 1080, 1080, (1000, 1080)),  # short side equal to cap
        (4000, 3000, None, (4000, 3000)),  # no cap
        (4000, 3000, 5000, (4000, 3000)),  # cap above size
        (4001, 3001, 1000, (1333, 1000)),  # exact, not rounded to even
    ],
)
def test_capped_size(w, h, cap, expected):
    assert plan.capped_size(w, h, cap) == expected


@pytest.mark.parametrize("cap", [None, 480, 720, 1080, 2160])
@pytest.mark.parametrize("size", [(4000, 3000), (3000, 4000), (5000, 5000), (400, 300)])
def test_capped_size_matches_video_area_ratio(size, cap):
    w, h = size
    nw, nh = plan.capped_size(w, h, cap)
    ratio = compressor._resolution_scale_factor(w, h, cap)
    assert nw * nh / (w * h) == pytest.approx(ratio, rel=0.01)


@pytest.mark.parametrize(
    ("name", "fmt", "ext"),
    [
        ("a.jpg", "same", ".jpg"),
        ("a.JPG", "same", ".jpg"),
        ("a.jpeg", "same", ".jpeg"),
        ("a.JPEG", "same", ".jpeg"),
        ("a.png", "same", ".png"),
        ("a.webp", "same", ".webp"),
        ("a.heic", "same", ".jpg"),
        ("a.HEIF", "same", ".jpg"),
        ("a.avif", "same", ".jpg"),
        # an already-JPEG source keeps its own (lowercased) extension when jpeg is chosen
        ("a.jpeg", "jpeg", ".jpeg"),
        ("a.JPEG", "jpeg", ".jpeg"),
        ("a.JPG", "jpeg", ".jpg"),
        *[
            (f"a{e}", fmt, out)
            for e in (".png", ".webp", ".heic", ".heif", ".avif")
            for fmt, out in (("jpeg", ".jpg"), ("webp", ".webp"), ("png", ".png"))
        ],
        *[
            (f"a{e}", fmt, out)
            for e in (".jpg", ".jpeg")
            for fmt, out in (("webp", ".webp"), ("png", ".png"))
        ],
    ],
)
def test_output_extension(name, fmt, ext):
    assert plan.output_extension(f"/x/{name}", fmt) == ext


def test_output_formats():
    assert plan.OUTPUT_FORMATS == ("same", "jpeg", "webp", "png")


def test_result_path_unchanged_extension_is_source():
    assert plan.result_path("/x/a.jpg", "same", lambda p: True) == "/x/a.jpg"
    assert plan.result_path("/x/a.jpeg", "same", lambda p: True) == "/x/a.jpeg"
    assert plan.result_path("/x/a.JPG", "jpeg", lambda p: True) == "/x/a.JPG"
    assert plan.result_path("/x/a.jpeg", "jpeg", lambda p: True) == "/x/a.jpeg"


def test_result_path_free_name():
    assert plan.result_path("/x/a.png", "webp", lambda p: False) == "/x/a.webp"


def test_result_path_collisions():
    taken = {"/x/a.jpg"}
    assert plan.result_path("/x/a.heic", "same", taken.__contains__) == "/x/a_1.jpg"
    taken.add("/x/a_1.jpg")
    assert plan.result_path("/x/a.heic", "same", taken.__contains__) == "/x/a_2.jpg"


def test_free_path_shared_with_upscale():
    assert upscale_plan.free_path("/x/a", ".jpg", lambda p: p == "/x/a.jpg") == "/x/a_1.jpg"


@pytest.mark.parametrize(
    ("name", "group"),
    [
        ("a.JPG", "jpg"),
        ("a.jpeg", "jpg"),
        ("a.png", "png"),
        ("a.webp", "webp"),
        ("a.HEIC", "heic"),
        ("a.heif", "heic"),
        ("a.avif", "avif"),
    ],
)
def test_format_group(name, group):
    assert plan.format_group(f"/x/{name}") == group


@pytest.mark.parametrize(
    ("name", "fmt", "strip", "allowed"),
    [
        ("a.jpg", "same", False, True),
        ("a.jpg", "same", True, False),
        ("a.heic", "same", False, True),
        ("a.heic", "jpeg", False, True),
        ("a.heic", "webp", False, False),
        ("a.heic", "png", False, False),
        ("a.jpg", "png", False, False),
        ("a.jpg", "webp", False, False),
        ("a.png", "jpeg", False, True),
        ("a.png", "same", False, False),
    ],
)
def test_live_keep_clip_allowed(name, fmt, strip, allowed):
    assert plan.live_keep_clip_allowed(f"/x/{name}", fmt, strip) is allowed


def test_skip_reason():
    assert plan.skip_reason("/x/a.gif") == "format not supported"
    assert plan.skip_reason("/x/a.JPG") is None
    assert plan.skip_reason("/x/a.avif") is None


def test_jpeg_input_extensions_reused():
    assert plan.JPEG_INPUT_EXTENSIONS is upscale_plan.JPEG_OUTPUT_EXTENSIONS
