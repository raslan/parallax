"""EXIF date, camera and GPS from an open Pillow image (JPEG, PNG, WebP, HEIC, AVIF).

`Image._getexif()` is a JPEG-era method that HEIC and AVIF images do not have, so this
reads through `getexif()` and its sub-IFDs instead.
"""

import json
import struct
from dataclasses import dataclass
from datetime import datetime

from PIL import Image

_EXIF_IFD = 0x8769
_GPS_IFD = 0x8825
_DATE_TIME_ORIGINAL = 0x9003
_DATE_TIME = 0x0132
_MAKE = 0x010F
_MODEL = 0x0110
_DATE_FORMAT = "%Y:%m:%d %H:%M:%S"


@dataclass
class ExifFields:
    date: float | None = None
    gps: str | None = None
    camera: str | None = None


def read_exif(img: Image.Image) -> ExifFields:
    """Never raises: a file with unreadable EXIF just has no EXIF fields."""
    fields = ExifFields()
    try:
        exif = img.getexif()
        if not exif:
            return fields
        dt_str = exif.get_ifd(_EXIF_IFD).get(_DATE_TIME_ORIGINAL) or exif.get(_DATE_TIME)
        if dt_str:
            try:
                fields.date = datetime.strptime(dt_str, _DATE_FORMAT).timestamp()
            except ValueError:
                pass
        make = exif.get(_MAKE, "")
        model = exif.get(_MODEL, "")
        if make or model:
            fields.camera = f"{make} {model}".strip()
        gps = exif.get_ifd(_GPS_IFD)
        if gps:
            fields.gps = json.dumps({"raw": str(dict(gps))})
    except (AttributeError, ValueError, KeyError, TypeError, struct.error, OSError):
        pass
    return fields
