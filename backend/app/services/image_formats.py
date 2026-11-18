"""HEIC/HEIF/AVIF support for Pillow.

Importing this module teaches Pillow to open HEIC and HEIF (via pillow-heif).
AVIF needs nothing: Pillow 13 reads it natively. Every module that opens a user's
image imports this one, so a new `Image.open` call site is covered by importing it.
"""

import io
import os

from PIL import Image
from pillow_heif import register_heif_opener

register_heif_opener()

HEIF_EXTENSIONS: frozenset[str] = frozenset({".heic", ".heif"})
AVIF_EXTENSION = ".avif"


def is_heif(path: str) -> bool:
    return os.path.splitext(path)[1].lower() in HEIF_EXTENSIONS


def render_jpeg(path: str, quality: int = 90) -> bytes:
    """Frame 0 of an image as 8-bit RGB JPEG bytes (the ICC profile is kept).

    Used by the viewer for HEIC/HEIF, which browsers cannot show. Raises
    ValueError("cannot decode image") on any decode failure.
    """
    try:
        with Image.open(path) as img:
            if hasattr(img, "n_frames"):
                img.seek(0)
            icc = img.info.get("icc_profile")
            rgb = img.convert("RGB")
        out = io.BytesIO()
        rgb.save(out, "JPEG", quality=quality, icc_profile=icc)
        return out.getvalue()
    except Exception as exc:
        raise ValueError("cannot decode image") from exc
