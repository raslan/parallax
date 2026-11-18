"""Tiny synthetic HEIC/AVIF files for tests. No real photos ever enter the repo."""

import pillow_heif  # noqa: F401 - registers the HEIF opener/saver
from PIL import Image

EXIF_DATE = "2026:10:02 09:25:33"


def make_exif(orientation: int | None = None) -> Image.Exif:
    exif = Image.Exif()
    exif[0x010F] = "Apple"
    exif[0x0110] = "iPhone 13"
    exif.get_ifd(0x8769)[0x9003] = EXIF_DATE
    exif.get_ifd(0x8825)[1] = "N"
    if orientation is not None:
        exif[0x0112] = orientation
    return exif


def make_heic(path, size=(40, 20), orientation=None, frames=1) -> None:
    """Save a HEIC with Apple/iPhone 13 EXIF, a date and a GPS entry."""
    img = Image.new("RGB", size, (200, 40, 40))
    kwargs: dict = {"format": "HEIF", "exif": make_exif(orientation).tobytes()}
    if frames > 1:
        kwargs["save_all"] = True
        kwargs["append_images"] = [Image.new("RGB", size, (40, 40, 200)) for _ in range(frames - 1)]
    img.save(path, **kwargs)


def make_avif(path, size=(40, 20), alpha=False) -> None:
    """Save an AVIF with Pillow's own encoder (RGBA when `alpha`)."""
    mode = "RGBA" if alpha else "RGB"
    colour = (40, 200, 40, 128) if alpha else (40, 200, 40)
    Image.new(mode, size, colour).save(path, format="AVIF")
