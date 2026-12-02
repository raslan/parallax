import pytest

from app.services.compress_estimator import (
    CONSTANTS,
    PROFILED_FAMILIES,
    base_ratio,
    curve_relative,
    native_quality,
    source_density,
    video_ratio,
)


def test_source_density_is_bits_per_pixel_per_frame():
    expected = 2_000_000 / (1920 * 1080 * 25)
    assert source_density(2_000_000, 1920, 1080, 25) == pytest.approx(expected)
    good = (2_000_000, 1920, 1080, 25)
    for i in range(4):
        for bad in (None, 0):
            args = list(good)
            args[i] = bad
            assert source_density(*args) is None


def test_base_ratio_matches_the_fitted_lines():
    assert base_ratio("hevc", 0.02) == pytest.approx(0.736, abs=0.002)
    assert base_ratio("h264", 0.1) == pytest.approx(0.179, abs=0.002)
    assert base_ratio("vp9", 0.02) == pytest.approx(1.130, abs=0.003)
    assert base_ratio("HEVC", 0.02) == base_ratio("hevc", 0.02)
    assert base_ratio("mpeg2video", 0.02) is None
    assert base_ratio(None, 0.02) is None
    assert base_ratio("hevc", None) is None


def test_base_ratio_is_clamped():
    assert base_ratio("hevc", 1e-9) == 3.0
    assert base_ratio("h264", 1e6) == 0.05


def test_native_quality_applies_the_offset():
    assert native_quality("nvenc", 35) == 35
    assert native_quality("qsv", 35) == 28
    assert native_quality("vaapi", 35) == 29
    assert native_quality("qsv", 2) == 0
    assert native_quality("nvenc", 99) == 51


def test_curve_hits_the_listed_points_and_interpolates_in_log_space():
    assert curve_relative("nvenc", 28) == pytest.approx(2.32)
    assert curve_relative("nvenc", 31.5) == pytest.approx(2.32**0.5, rel=0.01)
    assert curve_relative("qsv", 21) == pytest.approx(4.633, rel=0.01)


def test_curve_extends_with_the_end_slope_and_is_monotonic():
    for family in PROFILED_FAMILIES:
        values = [curve_relative(family, q) for q in range(0, 52)]
        assert all(a > b for a, b in zip(values, values[1:]))
    assert curve_relative("nvenc", 51) < 0.36


def test_video_ratio_scales_by_multiplier_and_speed():
    base = 0.736
    nv, rough = video_ratio("hevc", 0.02, "nvenc", 35, "medium")
    assert rough is False
    assert nv == pytest.approx(base, abs=0.002)
    qsv, _ = video_ratio("hevc", 0.02, "qsv", 35, "medium")
    vaapi, _ = video_ratio("hevc", 0.02, "vaapi", 35, "medium")
    nv_fast, _ = video_ratio("hevc", 0.02, "nvenc", 35, "fast")
    qsv_fast, _ = video_ratio("hevc", 0.02, "qsv", 35, "fast")
    assert qsv == pytest.approx(nv * 1.48, rel=0.001)
    assert vaapi == pytest.approx(nv * 1.33, rel=0.001)
    assert nv_fast == pytest.approx(nv * 1.14, rel=0.001)
    assert qsv_fast == qsv


def test_video_ratio_is_rough_without_a_model():
    for family in (None, "software", "amf"):
        assert video_ratio("hevc", 0.02, family, 35, "medium") == (1.0, True)
    assert video_ratio("mpeg2video", 0.02, "nvenc", 35, "medium") == (1.0, True)
    assert video_ratio("hevc", None, "nvenc", 35, "medium") == (1.0, True)


def test_constants_have_the_documented_keys():
    assert set(CONSTANTS["source"]) == {"vp9", "hevc", "h264"}
    assert CONSTANTS["ratio_min"] == 0.05 and CONSTANTS["ratio_max"] == 3.0
    assert CONSTANTS["about_same_low"] == 0.85 and CONSTANTS["about_same_high"] == 1.15
