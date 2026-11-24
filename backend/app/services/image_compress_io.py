"""Pillow encoder for image compression: re-encode at a quality, optionally capped in size.

`encode_image` writes the result to a temp path; `encode_to_bytes` encodes into memory for the
estimator. Both go through `_encode`. Loading reuses `upscale_image_io.load_image` (orientation
baked in, alpha handled, EXIF and ICC carried, animated images refused).

The image is rebuilt from its pixels, so XMP is never carried (not even with Strip metadata
off); only EXIF (unless stripped) and the ICC profile survive. `encode_image` removes a partial
file it left at `tmp` when the encode fails (best effort), so the caller need not.
"""

import contextlib
import io
import os

from PIL import Image

from app.services.image_compress_plan import capped_size
from app.services.upscale_image_io import LoadedImage, UnsupportedImage, load_image


class EncodeError(Exception):
    """Building or writing the result failed (a full disk, an encoder fault): an error, not a skip.

    Unreadable, unsupported or animated inputs stay `UnsupportedImage`.
    """


_PIL_FORMAT = {"jpeg": "JPEG", "webp": "WEBP", "png": "PNG"}


def _target(fmt: str, loaded: LoadedImage) -> str:
    """Pillow format name; "same" follows the source (HEIC/HEIF/AVIF already load as JPEG)."""
    if fmt == "same":
        return loaded.fmt
    if fmt not in _PIL_FORMAT:
        raise UnsupportedImage("unknown format")
    return _PIL_FORMAT[fmt]


def _build(loaded: LoadedImage, target: str, max_resolution: int | None) -> Image.Image:
    img = Image.fromarray(loaded.rgb, "RGB")
    size = capped_size(img.width, img.height, max_resolution)
    alpha = loaded.alpha
    if size != img.size:
        img = img.resize(size, Image.Resampling.LANCZOS)
        if alpha is not None:
            alpha = alpha.resize(size, Image.Resampling.LANCZOS)
    if alpha is not None:
        if target == "JPEG":  # no alpha in JPEG: flatten onto white, never onto black
            white = Image.new("RGB", img.size, (255, 255, 255))
            white.paste(img, mask=alpha)
            img = white
        else:
            img.putalpha(alpha)
    return img


def _encode(
    src_path: str,
    dest,
    fmt: str,
    quality: int,
    max_resolution: int | None,
    strip_metadata: bool,
) -> tuple[int, int]:
    """Encode into `dest` (a path or a file object); returns the result's (w, h)."""
    loaded = load_image(src_path)
    target = _target(fmt, loaded)
    try:
        img = _build(loaded, target, max_resolution)
        kwargs: dict = {}
        if loaded.icc:
            kwargs["icc_profile"] = loaded.icc
        if loaded.exif and not strip_metadata:
            kwargs["exif"] = loaded.exif
        if target == "JPEG":
            kwargs.update(quality=quality, optimize=True, progressive=True)
        elif target == "WEBP":
            kwargs.update(quality=quality, method=6)
        else:
            kwargs.update(optimize=True, compress_level=9)
        img.save(dest, format=target, **kwargs)
    except Exception as exc:  # encoder failure must not crash the batch
        if isinstance(dest, str):  # best effort: never leave a partial file at the temp path
            with contextlib.suppress(OSError):
                os.remove(dest)
        if isinstance(exc, UnsupportedImage):
            raise
        raise EncodeError(f"could not encode image: {type(exc).__name__}") from exc
    return img.size


def encode_image(
    src_path: str,
    tmp: str,
    fmt: str,
    quality: int,
    max_resolution: int | None,
    strip_metadata: bool,
) -> tuple[int, int]:
    """Write the compressed image to `tmp` and return its (w, h).

    Raises `UnsupportedImage` when the file can't be read or `fmt` is unknown, and `EncodeError`
    when writing fails; any partial file at `tmp` is removed first (best effort).
    """
    return _encode(src_path, tmp, fmt, quality, max_resolution, strip_metadata)


def encode_to_bytes(
    src_path: str,
    fmt: str,
    quality: int,
    max_resolution: int | None,
    strip_metadata: bool,
) -> tuple[int, tuple[int, int]]:
    """Encode in memory; returns (size in bytes, (w, h)). For the estimator."""
    buf = io.BytesIO()
    size = _encode(src_path, buf, fmt, quality, max_resolution, strip_metadata)
    return buf.tell(), size
