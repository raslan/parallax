import pytest

from app.services import image_compress_plan as plan
from app.services import upscale_plan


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


def _area_ratio(w, h, cap):
    """Pixel-area ratio a short-side cap should cause: 1 when it does not apply."""
    if not cap or min(w, h) <= cap:
        return 1.0
    return (cap / min(w, h)) ** 2


@pytest.mark.parametrize("cap", [None, 480, 720, 1080, 2160])
@pytest.mark.parametrize("size", [(4000, 3000), (3000, 4000), (5000, 5000), (400, 300)])
def test_capped_size_matches_the_area_ratio(size, cap):
    w, h = size
    nw, nh = plan.capped_size(w, h, cap)
    ratio = _area_ratio(w, h, cap)
    assert nw * nh / (w * h) == pytest.approx(ratio, rel=0.01)
    if cap and min(w, h) > cap:
        assert min(nw, nh) == cap  # the cap applied: the short side is exactly the cap
    else:
        assert (nw, nh) == (w, h) and ratio == 1.0


def test_capped_size_area_ratio_is_not_one_when_the_cap_applies():
    nw, nh = plan.capped_size(4000, 3000, 1080)
    ratio = _area_ratio(4000, 3000, 1080)
    assert ratio == pytest.approx((1080 / 3000) ** 2)
    assert nw * nh / (4000 * 3000) == pytest.approx(ratio, rel=0.01)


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


def test_result_path_for_a_name_without_an_extension():
    assert plan.output_extension("/x/README", "png") == ".png"
    assert plan.output_extension("/x/README", "same") == ""
    assert plan.result_path("/x/README", "png", lambda p: False) == "/x/README.png"
    assert plan.result_path("/x/README", "png", lambda p: p == "/x/README.png") == "/x/README_1.png"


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
    assert plan.skip_reason("README") == "format not supported"  # no extension


def test_converted_input_extensions_reused():
    assert plan.CONVERTED_INPUT_EXTENSIONS is upscale_plan.JPEG_OUTPUT_EXTENSIONS
