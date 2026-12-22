"""Carry a file's tags through a rewrite: Audio Compress, Audio Toolbox and the track engine.

ffmpeg carries most of them (`metadata_args`). Its WAV, AIFF and raw AAC writers keep only a few
tags or none, so the source's ID3 block is copied with mutagen afterwards (`copy_id3`), and MP4
atoms likewise (`copy_mp4_atoms`). Pictures are `audio_cover`'s job.
"""

import logging
import os

import mutagen
from mutagen.asf import ASF
from mutagen.id3 import ID3, ID3NoHeaderError
from mutagen.mp4 import MP4, MP4FreeForm

logger = logging.getLogger(__name__)

# Ogg keeps its tags on the audio stream, every other format on the file.
_OGG = (".opus", ".ogg", ".oga")
_ID3_BY_HAND = (".wav", ".aiff", ".aif", ".aac")
_M4A = (".m4a", ".m4b")
# Vorbis comments that reach an MP4 without help: ffmpeg's own names, and the picture blocks.
_MP4_NAMED = {
    "title", "artist", "albumartist", "album_artist", "album", "composer", "genre", "date",
    "comment", "copyright", "grouping", "lyrics", "description", "synopsis", "tracknumber",
    "track", "discnumber", "disc", "encoder", "metadata_block_picture", "coverart",
}  # fmt: skip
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


def container_args(codec: str | None, out: str) -> list[str]:
    """What `out` needs to hold `codec`."""
    # For these names ffmpeg picks its iPod writer, which refuses Opus.
    if codec == "opus" and _ext(out) in _M4A:
        return ["-movflags", "+faststart", "-f", "mp4"]
    return []


def copy_custom_tags(src: str, out: str) -> list[str]:
    """Give `out`, Opus in M4A, the tags of `src` that ffmpeg has no MP4 name for. Returns one
    warning for each thing left out.

    Raises when `out` cannot be written, so the caller keeps the source."""
    if _ext(out) not in _M4A:
        return []
    written = MP4(out)
    if written.info.codec != "Opus":
        return []
    try:
        custom = _custom_tags(src)
    except Exception as exc:  # noqa: BLE001 - mutagen raises many types for damaged tags
        logger.warning("could not read tags (%s)", type(exc).__name__)
        return ["Could not read the file's tags, so not all of them may have been copied"]
    if not custom:
        return []
    if written.tags is None:
        written.add_tags()
    written.tags.update(custom)
    written.save()
    return []


def copy_mp4_atoms(src: str, out: str) -> None:
    """Give `out` every iTunes-style atom of `src`, both MP4 family: ffmpeg drops the `----` ones
    and many others. Raises when either file cannot be read or written."""
    tags = MP4(src).tags or {}
    # A numbered key points into a `keys` table, which ffmpeg writes itself.
    atoms = {key: value for key, value in tags.items() if not key.startswith("\x00")}
    if not atoms:
        return
    written = MP4(out)
    written.update(atoms)  # adds the tag block when there is none
    written.save()


def _custom_tags(path: str) -> dict[str, list[MP4FreeForm]]:
    if _ext(path) in _M4A:
        tags = MP4(path).tags or {}
        return {key: list(value) for key, value in tags.items() if key.startswith("----:")}
    if _ext(path) not in _OGG:
        return {}
    audio = mutagen.File(path)
    return {
        f"----:com.apple.iTunes:{name}": [MP4FreeForm(v.encode("utf-8")) for v in audio[name]]
        for name in (audio.tags or {}).keys()  # noqa: SIM118 - a mutagen tag container
        if name.lower() not in _MP4_NAMED and not name.lower().startswith("chapter")
    }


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
