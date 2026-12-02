"""Density-based size estimate for HEVC compress, per encoder family.

The constants live in ``compress_estimator.json`` and are served to the page by
``GET /compress/estimator``, so the Python and TypeScript estimates share one
table. The fixtures in ``tests/fixtures/compress_estimate_cases.json`` pin both.
"""

import json
import math
from pathlib import Path

CONSTANTS: dict = json.loads((Path(__file__).with_name("compress_estimator.json")).read_text())

PROFILED_FAMILIES = ("nvenc", "qsv", "vaapi")

_MAX_NATIVE_Q = 51


def source_density(
    video_bitrate: float | None,
    width: int | None,
    height: int | None,
    fps: float | None,
) -> float | None:
    """Bits per pixel per frame, or None when any input is missing or not positive."""
    if not video_bitrate or not width or not height or not fps:
        return None
    if min(video_bitrate, width, height, fps) <= 0:
        return None
    return video_bitrate / (width * height * fps)


def base_ratio(source_codec: str | None, density: float | None) -> float | None:
    """Output/source video size at NVENC cq35, or None when the source is not modelled."""
    if not source_codec or density is None or density <= 0:
        return None
    fit = CONSTANTS["source"].get(source_codec.lower())
    if fit is None:
        return None
    ratio = math.exp(fit["a"] + fit["b"] * math.log(density))
    return min(max(ratio, CONSTANTS["ratio_min"]), CONSTANTS["ratio_max"])


def native_quality(family: str, setting: int) -> int:
    """The encoder's own quality number for a UI setting (NVENC-equivalent)."""
    native = round(setting + CONSTANTS["profiles"][family]["offset"])
    return min(max(native, 0), _MAX_NATIVE_Q)


def curve_relative(family: str, native_q: float) -> float:
    """Size relative to the encoder's own q35, linear in ln(size) between points."""
    pts = CONSTANTS["profiles"][family]["curve"]
    if native_q <= pts[0][0]:
        lo, hi = pts[0], pts[1]
    elif native_q >= pts[-1][0]:
        lo, hi = pts[-2], pts[-1]
    else:
        lo, hi = pts[0], pts[1]
        for a, b in zip(pts, pts[1:]):
            if a[0] <= native_q <= b[0]:
                lo, hi = a, b
                break
    slope = (math.log(hi[1]) - math.log(lo[1])) / (hi[0] - lo[0])
    return math.exp(math.log(lo[1]) + slope * (native_q - lo[0]))


def video_ratio(
    source_codec: str | None,
    density: float | None,
    family: str | None,
    setting: int,
    speed: str,
) -> tuple[float, bool]:
    """(video size ratio, rough). Rough means the model could not be used: ratio is 1.0."""
    base = base_ratio(source_codec, density)
    if base is None or family not in PROFILED_FAMILIES:
        return 1.0, True
    profile = CONSTANTS["profiles"][family]
    q = native_quality(family, setting)
    rel = curve_relative(family, q) / curve_relative(family, profile["anchor_q"])
    speed_factor = CONSTANTS["speed"][family].get(speed, 1.0)
    return base * profile["multiplier"] * rel * speed_factor, False
