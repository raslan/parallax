"""Content date, camera and GPS from an open Pillow image (JPEG, PNG, WebP, HEIC, AVIF).

`Image._getexif()` is a JPEG-era method that HEIC and AVIF images do not have, so this
reads through `getexif()` and its sub-IFDs instead.

The date is the oldest valid creation date the header holds (EXIF `DateTimeOriginal` and
`DateTimeDigitized`, XMP `CreateDate` / `photoshop:DateCreated`, IPTC `DateCreated`, PNG
`Creation Time`); only when there is none does a modify date (EXIF `DateTime`, XMP `ModifyDate`)
count. ICC profile dates, GPS times and UTC offsets are never read. See `date_reader`.
"""

import json
import re
import struct
from dataclasses import dataclass

from PIL import Image, IptcImagePlugin

from app.services.date_reader import content_date

_EXIF_IFD = 0x8769
_GPS_IFD = 0x8825
_DATE_TIME_ORIGINAL = 0x9003
_DATE_TIME_DIGITIZED = 0x9004
_DATE_TIME = 0x0132
_ORIENTATION = 0x0112
_MAKE = 0x010F
_MODEL = 0x0110
_IPTC_DATE_CREATED = (2, 55)

_XMP_KEYS = ("xmp", "XML:com.adobe.xmp")
_XMP_CREATED = re.compile(
    r'(?:xmp:CreateDate|photoshop:DateCreated)(?:\s*=\s*"|\s*>\s*)([^"<\s][^"<]*)'
)
_XMP_MODIFIED = re.compile(r'xmp:ModifyDate(?:\s*=\s*"|\s*>\s*)([^"<\s][^"<]*)')


@dataclass
class ExifFields:
    date: float | None = None
    gps: str | None = None
    camera: str | None = None
    orientation: int | None = None


def _xmp_packet(img: Image.Image) -> str:
    for key in _XMP_KEYS:
        raw = img.info.get(key)
        if isinstance(raw, bytes):
            return raw.decode("utf-8", "replace")
        if isinstance(raw, str):
            return raw
    return ""


def _iptc_date(img: Image.Image) -> list[str]:
    info = IptcImagePlugin.getiptcinfo(img) or {}
    raw = info.get(_IPTC_DATE_CREATED)
    return [raw.decode("ascii", "replace")] if isinstance(raw, bytes) else []


def read_exif(img: Image.Image) -> ExifFields:
    """Never raises: a file with unreadable metadata just has no such fields."""
    fields = ExifFields()
    creation: list[object] = []
    modified: list[object] = []
    try:
        exif = img.getexif()
        if exif:
            ifd = exif.get_ifd(_EXIF_IFD)
            creation += [ifd.get(_DATE_TIME_ORIGINAL), ifd.get(_DATE_TIME_DIGITIZED)]
            modified.append(exif.get(_DATE_TIME))
            orientation = exif.get(_ORIENTATION)
            if isinstance(orientation, int) and 1 <= orientation <= 8:
                fields.orientation = orientation
            make = exif.get(_MAKE, "")
            model = exif.get(_MODEL, "")
            if make or model:
                fields.camera = f"{make} {model}".strip()
            gps = exif.get_ifd(_GPS_IFD)
            if gps:
                fields.gps = json.dumps({"raw": str(dict(gps))})
    except (AttributeError, ValueError, KeyError, TypeError, struct.error, OSError):
        pass
    try:
        packet = _xmp_packet(img)
        creation += _XMP_CREATED.findall(packet)
        modified += _XMP_MODIFIED.findall(packet)
        creation.append(img.info.get("Creation Time"))
        creation += _iptc_date(img)
    except (SyntaxError, AttributeError, ValueError, KeyError, TypeError, struct.error, OSError):
        pass  # Pillow raises SyntaxError for a malformed IPTC block; the dates found so far stay
    fields.date = content_date(creation, modified)
    return fields
