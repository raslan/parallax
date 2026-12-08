"""Carry a file's embedded cover art through Audio Compress and Audio Toolbox.

ffmpeg writes the audio only: it refuses a picture stream for Opus, Ogg, WAV and raw AAC, drops
one for AIFF and writes it into WMA as a real video track. So the pictures are copied afterwards
with mutagen, byte for byte, into the place each format keeps them. Only tag pictures are read, so
a real video track in the source is never carried into the output.

A picture is held as a mutagen FLAC `Picture` (type, mime, description, data) on the way through.
"""

import base64
import logging
import os

import mutagen
from mutagen.asf import ASF, ASFByteArrayAttribute
from mutagen.flac import FLAC, Picture
from mutagen.id3 import APIC, ID3, ID3NoHeaderError
from mutagen.mp4 import MP4, AtomDataType, MP4Cover

logger = logging.getLogger(__name__)

# Read and written as a bare ID3 block at the start of the file, without parsing the audio: a raw
# AAC stream has no tags of its own, and an MP3's audio need not be readable to read its tags.
_LEADING_ID3 = (".mp3", ".aac")
_VORBIS_PICTURE = "metadata_block_picture"  # Ogg (Opus, Vorbis): a base64 FLAC picture block
_ASF_PICTURE = "WM/Picture"
_FRONT, _OTHER = 3, 0
# The picture formats an MP4-family file can label (GIF and WebP have no type players read).
_MP4_FORMATS = {
    "image/jpeg": AtomDataType.JPEG,
    "image/png": AtomDataType.PNG,
    "image/bmp": AtomDataType.BMP,
}


def copy_pictures(src: str, out: str) -> list[str]:
    """Give `out` the cover pictures of `src`. Returns one warning for each thing left out.

    Raises when `out` cannot be written, so the caller keeps the source. A source whose tags
    cannot be read is only a warning: its audio can still be processed."""
    try:
        pictures = _read(src)
    except Exception as exc:  # noqa: BLE001 - mutagen raises many types for damaged tags
        logger.warning("could not read cover art (%s)", type(exc).__name__)
        return ["Could not read the file's tags, so any cover art in it was not copied"]
    return _write(out, pictures) if pictures else []


def _picture(data: bytes, kind: int, mime: str, desc: str = "") -> Picture:
    picture = Picture()
    picture.data, picture.type, picture.mime, picture.desc = data, kind, mime, desc
    return picture


def _sniff(data: bytes) -> str | None:
    if data.startswith(b"\xff\xd8"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG"):
        return "image/png"
    if data.startswith(b"BM"):
        return "image/bmp"
    if data.startswith(b"GIF8"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _read(path: str) -> list[Picture]:
    if path.lower().endswith(_LEADING_ID3):
        try:
            return _from_id3(ID3(path))
        except ID3NoHeaderError:
            return []
    audio = mutagen.File(path)
    if audio is None or (audio.tags is None and not isinstance(audio, FLAC)):
        return []
    if isinstance(audio, MP4):
        # MP4 stores no picture type: the first one is the cover.
        return [
            _picture(bytes(c), _FRONT if n == 0 else _OTHER, _sniff(c) or "image/jpeg")
            for n, c in enumerate(audio.tags.get("covr", []))
        ]
    if isinstance(audio, ASF):
        return [_from_asf(a.value) for a in audio.tags.get(_ASF_PICTURE, [])]
    if isinstance(audio.tags, ID3):  # WAV, AIFF
        return _from_id3(audio.tags)
    blocks = (audio.tags or {}).get(_VORBIS_PICTURE, [])
    pictures = [Picture(base64.b64decode(b)) for b in blocks]
    return [*audio.pictures, *pictures] if isinstance(audio, FLAC) else pictures


def _from_id3(tags: ID3) -> list[Picture]:
    return [_picture(f.data, int(f.type), f.mime, f.desc) for f in tags.getall("APIC")]


def _from_asf(blob: bytes) -> Picture:
    """WM/Picture: type byte, data length, then mime and description as UTF-16 strings."""
    size = int.from_bytes(blob[1:5], "little")
    mime, desc = blob[5 : len(blob) - size].decode("utf-16-le").split("\0")[:2]
    return _picture(blob[len(blob) - size :], blob[0], mime, desc)


def _to_asf(p: Picture) -> ASFByteArrayAttribute:
    head = bytes([p.type]) + len(p.data).to_bytes(4, "little")
    return ASFByteArrayAttribute(head + f"{p.mime}\0{p.desc}\0".encode("utf-16-le") + p.data)


def _add_id3(tags: ID3, pictures: list[Picture]) -> None:
    for p in pictures:
        desc = p.desc
        while f"APIC:{desc}" in tags:  # frames are keyed by description: a repeat would replace
            desc += " "
        tags.add(APIC(encoding=3, mime=p.mime, type=p.type, desc=desc, data=p.data))


def _write(path: str, pictures: list[Picture]) -> list[str]:
    ext = os.path.splitext(path)[1].lower()
    if ext in _LEADING_ID3:
        try:
            tags = ID3(path)
        except ID3NoHeaderError:
            tags = ID3()
        _add_id3(tags, pictures)
        tags.save(path)
        return []

    audio = mutagen.File(path)
    if audio is None:
        return [f"Cover art was left out: a {ext} file has no place for it"]
    notes: list[str] = []
    if isinstance(audio, FLAC):
        for p in pictures:
            audio.add_picture(p)
    else:
        if audio.tags is None:
            audio.add_tags()
        if isinstance(audio, MP4):
            covers = []
            for p in pictures:
                kind = _sniff(p.data)
                if kind in _MP4_FORMATS:
                    covers.append(MP4Cover(p.data, _MP4_FORMATS[kind]))
                else:
                    name = (kind or p.mime).removeprefix("image/").upper()
                    notes.append(
                        f"A cover picture ({name}) was left out: an {ext[1:].upper()} file "
                        "holds only JPEG, PNG and BMP"
                    )
            if covers:
                audio.tags["covr"] = covers
        elif isinstance(audio, ASF):
            audio.tags[_ASF_PICTURE] = [_to_asf(p) for p in pictures]
        elif isinstance(audio.tags, ID3):
            _add_id3(audio.tags, pictures)
        else:
            audio.tags[_VORBIS_PICTURE] = [
                base64.b64encode(p.write()).decode("ascii") for p in pictures
            ]
    audio.save()
    return notes
