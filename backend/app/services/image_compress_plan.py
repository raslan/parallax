"""Pure planning helpers for image compression: output format and name, size cap, grouping.

No image IO here (only the injected `exists` for naming), so everything is unit-testable.
"""

import os
from collections.abc import Callable

from app.services.upscale_plan import (
    JPEG_OUTPUT_EXTENSIONS,
    SUPPORTED_EXTENSIONS,
    free_path,
)

OUTPUT_FORMATS = ("same", "jpeg", "webp", "png")
# HEIC/HEIF/AVIF are inputs only; with "same" they are saved as JPEG.
CONVERTED_INPUT_EXTENSIONS = JPEG_OUTPUT_EXTENSIONS
_FORMAT_EXTENSION = {"jpeg": ".jpg", "webp": ".webp", "png": ".png"}
_JPEG_EXTENSIONS = {".jpg", ".jpeg"}


def _ext(path: str) -> str:
    return os.path.splitext(path)[1].lower()


def output_extension(src_path: str, fmt: str) -> str:
    """Extension of the compressed file. `same` keeps JPEG/PNG/WebP as they are (lowercased)."""
    ext = _ext(src_path)
    if fmt == "jpeg" and ext in _JPEG_EXTENSIONS:
        return ext  # already a JPEG: never rename it
    if fmt in _FORMAT_EXTENSION:
        return _FORMAT_EXTENSION[fmt]
    return ".jpg" if ext in CONVERTED_INPUT_EXTENSIONS else ext


def result_path(src_path: str, fmt: str, exists: Callable[[str], bool] = os.path.exists) -> str:
    """The source path when the extension is unchanged, else `<stem><ext>` that is free
    (`_1`, `_2`, … when a different file already has that name)."""
    ext = output_extension(src_path, fmt)
    if ext == _ext(src_path):
        return src_path
    return free_path(os.path.splitext(src_path)[0], ext, exists)


def capped_size(w: int, h: int, cap: int | None) -> tuple[int, int]:
    """Size after capping the short side at `cap` (video's rule: unchanged when it already fits).

    Landscape and square scale by height, portrait by width, aspect kept, exact sizes.
    """
    if not cap or not w or not h:
        return w, h
    short = min(w, h)
    if short <= cap:
        return w, h
    if w >= h:
        return max(1, (w * cap + short // 2) // short), cap
    return cap, max(1, (h * cap + short // 2) // short)


def format_group(path: str) -> str:
    """Estimate group of an input: lowercase extension, jpg/jpeg and heic/heif merged."""
    ext = _ext(path).lstrip(".")
    if ext == "jpeg":
        return "jpg"
    if ext == "heif":
        return "heic"
    return ext


def live_keep_clip_allowed(src_path: str, fmt: str, strip_metadata: bool) -> bool:
    """A Live Photo keeps its clip only when the result is a JPEG and metadata is not stripped."""
    return not strip_metadata and output_extension(src_path, fmt) in _JPEG_EXTENSIONS


def skip_reason(path: str) -> str | None:
    if _ext(path) not in SUPPORTED_EXTENSIONS:
        return "format not supported"
    return None
