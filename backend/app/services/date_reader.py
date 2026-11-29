"""One content date from the raw date tags a file carries.

Probes hand this module the tag values they found (ffprobe format and stream tags, EXIF, XMP,
PNG text) and get back a single unix time: the oldest valid creation-type date, else the oldest
valid modify-type date, else None. The caller falls back to the file's mtime. No DB, no I/O.

A value is junk, and ignored, when it is zeroed (`0000:00:00 ...`), time-only, unparseable,
before 1971-01-01 UTC (the usual "no clock" values: 1970, 1904) or more than a day in the future.
Dates with no time of day (`20190304`, `2019-03-04`) read as 12:00 UTC so a timezone never moves
the day; a bare year reads as 1 July. A timestamp with no offset is UTC.
"""

import re
import time
from collections.abc import Iterable, Mapping
from datetime import UTC, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

# Lower-case names of the container-level tags that hold a creation date, as ffprobe spells them
# (Matroska keeps its own case, so lookups go through `collect`, which ignores case).
CONTAINER_CREATION_TAGS: tuple[str, ...] = (
    "creation_time",
    "date",
    "encoded_date",
    "com.apple.quicktime.creationdate",
    "date_recorded",
    "date_released",
    "originaldate",
    "recordingtime",
    "year",
    "originalyear",
)

_FLOOR = 365 * 86400  # 1971-01-01 UTC
_DAY = 86400

_COMPACT = re.compile(r"^(\d{4})(\d{2})(\d{2})$")
_YEAR = re.compile(r"^(\d{4})$")
_YEAR_MONTH = re.compile(r"^(\d{4})-(\d{2})$")
_DATE_ONLY = re.compile(r"^(\d{4})[-:/](\d{2})[-:/](\d{2})$")
# Hour is required, minutes and seconds are optional (ID3v2.4 allows `2019-03-04T05`), and an
# offset may be whole hours (`+05`), `+0530` or `+05:30`.
_DATE_TIME = re.compile(
    r"^(\d{4})[-:/](\d{2})[-:/](\d{2})[T ](\d{2})(?::(\d{2})(?::(\d{2})(?:[.,]\d+)?)?)?"
    r"\s*(Z|[+-]\d{2}(?::?\d{2})?)?$"
)
_RFC_1123 = re.compile(r"^[A-Za-z]{3}, \d{1,2} [A-Za-z]{3} \d{4} ")  # the PNG standard's form


def _offset(raw: str | None) -> timezone:
    if not raw or raw == "Z":
        return UTC
    sign = -1 if raw[0] == "-" else 1
    digits = raw[1:].replace(":", "")
    return timezone(sign * timedelta(hours=int(digits[:2]), minutes=int(digits[2:] or 0)))


def _moment(text: str) -> datetime | None:
    if m := _COMPACT.match(text) or _DATE_ONLY.match(text):
        return datetime(int(m[1]), int(m[2]), int(m[3]), 12, tzinfo=UTC)
    if m := _YEAR_MONTH.match(text):
        return datetime(int(m[1]), int(m[2]), 15, 12, tzinfo=UTC)
    if m := _YEAR.match(text):
        return datetime(int(m[1]), 7, 1, 12, tzinfo=UTC)
    if m := _DATE_TIME.match(text):
        return datetime(
            int(m[1]),
            int(m[2]),
            int(m[3]),
            int(m[4]),
            int(m[5] or 0),
            int(m[6] or 0),
            tzinfo=_offset(m[7]),
        )
    if _RFC_1123.match(text):
        moment = parsedate_to_datetime(text)
        return moment if moment.tzinfo else moment.replace(tzinfo=UTC)
    return None


def parse_date(value: object) -> float | None:
    """Unix seconds for one raw tag value, or None when it is unparseable or junk."""
    if value is None:
        return None
    text = str(value).strip()
    if text.upper().startswith("UTC "):
        text = text[4:].strip()
    try:
        moment = _moment(text)
        stamp = moment.timestamp() if moment else None
    except (ValueError, OverflowError):  # month 13, year 0000
        return None
    if stamp is None or stamp < _FLOOR or stamp > time.time() + _DAY:
        return None
    return stamp


def collect(tags: Mapping[str, object] | None, names: Iterable[str]) -> list[str]:
    """The values of the tags called any of `names`, whatever their case, as strings."""
    wanted = {n.lower() for n in names}
    return [str(v) for k, v in (tags or {}).items() if k.lower() in wanted and v is not None]


def content_date(creation: Iterable[object], modified: Iterable[object] = ()) -> float | None:
    """The oldest valid creation date; else the oldest valid modify date; else None."""
    for group in (creation, modified):
        stamps = [s for v in group if (s := parse_date(v)) is not None]
        if stamps:
            return min(stamps)
    return None
