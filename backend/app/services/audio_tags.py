"""Carry a file's tags through Audio Compress and Audio Toolbox.

ffmpeg carries them (`metadata_args`), except into WAV, AIFF and raw AAC: its writers there keep
only a few tags or none, so the source's ID3 block is copied with mutagen afterwards
(`copy_id3`). Pictures are `audio_cover`'s job.
"""

import logging
import os

import mutagen
from mutagen.asf import ASF
from mutagen.id3 import ID3, ID3NoHeaderError

logger = logging.getLogger(__name__)

# Ogg keeps its tags on the audio stream, every other format on the file.
_OGG = (".opus", ".ogg", ".oga")
_ID3_BY_HAND = (".wav", ".aiff", ".aif", ".aac")
# Pictures are copied by `audio_cover`; the length and chapter times may no longer be true.
_LEFT_OUT = {"APIC", "TLEN", "CHAP", "CTOC"}


def _ext(path: str) -> str:
    return os.path.splitext(path)[1].lower()


def metadata_args(src: str, out: str) -> list[str]:
    """The ffmpeg arguments that give `out` the tags of `src`, on the file and on the audio stream:
    which of the two a format writes differs."""
    held = "0:s:a:0" if _ext(src) in _OGG else "0"
    args = ["-map_metadata", held, "-map_metadata:s:a", held]
    # ffmpeg has no common name for WMA's year, so no other format would take it as the date.
    if _ext(src) == ".wma" and _ext(out) != ".wma" and (year := _wma_year(src)):
        args += ["-metadata", f"date={year}", "-metadata:s:a", f"date={year}"]
    return args


def _wma_year(path: str) -> str | None:
    try:
        values = ASF(path).get("WM/Year")
    except Exception as exc:  # noqa: BLE001 - mutagen raises many types for damaged tags
        logger.warning("could not read the year of a WMA file (%s)", type(exc).__name__)
        return None
    return str(values[0]) if values else None


def copy_id3(src: str, out: str) -> list[str]:
    """Give `out`, a file of the same format as `src`, the ID3 tags ffmpeg did not write.
    Returns one warning for each thing left out.

    Raises when `out` cannot be written, so the caller keeps the source."""
    ext = _ext(out)
    if ext not in _ID3_BY_HAND:
        return []
    try:
        if ext == ".aac":  # a bare ID3 block in front of a stream that has no tags of its own
            tags = ID3(src)
        else:
            audio = mutagen.File(src)
            tags = None if audio is None else audio.tags
    except ID3NoHeaderError:
        return []
    except Exception as exc:  # noqa: BLE001 - mutagen raises many types for damaged tags
        logger.warning("could not read tags (%s)", type(exc).__name__)
        return ["Could not read the file's tags, so not all of them may have been copied"]
    frames = [f for f in tags.values() if f.FrameID not in _LEFT_OUT] if tags else []
    if not frames:
        return []

    if ext == ".aac":
        try:
            target, written = None, ID3(out)
        except ID3NoHeaderError:
            target, written = None, ID3()
    else:
        target = mutagen.File(out)
        if target.tags is None:
            target.add_tags()
        written = target.tags
    for frame in frames:
        written.add(frame)
    if target is None:
        written.save(out)
    else:
        target.save()
    return []
