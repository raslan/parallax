"""Tags survive Audio Compress and Audio Toolbox, from every source format to every output.

Real ffmpeg on generated media. The tags are written with mutagen, each the way its format stores
them, and read back with ffprobe. Every source also carries a picture, which must arrive once.
"""

import json
import subprocess

import mutagen
import pytest
from mutagen.id3 import COMM, ID3, TALB, TCOM, TCON, TDRC, TIT2, TPE1, TPE2, TRCK, TXXX

from app.services import audio_compressor as ac
from app.services import audio_toolbox as at
from tests.audio_samples import ffmpeg, needs_ffmpeg
from tests.test_audio_cover_art import (
    FORMATS,
    TARGETS,
    _attach,
    _catalogue,
    _compress,
    _covers,
    _source,
)

pytestmark = needs_ffmpeg

# As ffprobe names them.
TAGS = {
    "title": "Field notes",
    "artist": "Reader",
    "album": "Spring",
    "album_artist": "Archive",
    "genre": "Speech",
    "date": "2020",
    "track": "3",
    "composer": "Writer",
    "comment": "North shore",
}
# A tag with no standard name. ffmpeg neither reads nor writes one in an MP4-family file.
CUSTOM = {"mood": "calm"}
MP4_FAMILY = (".m4a", ".m4b")


@pytest.fixture
def db(fs_db, monkeypatch):
    monkeypatch.setattr(ac, "SessionLocal", fs_db)
    monkeypatch.setattr(at, "SessionLocal", fs_db)
    return fs_db


@pytest.fixture(scope="module")
def picture(tmp_path_factory) -> bytes:
    path = tmp_path_factory.mktemp("picture") / "front.png"
    ffmpeg("-f", "lavfi", "-i", "color=red:s=64x48", "-frames:v", "1", path)
    return path.read_bytes()


def _id3_frames() -> list:
    plain = (TIT2, TPE1, TALB, TPE2, TCON, TDRC, TRCK, TCOM)
    names = ("title", "artist", "album", "album_artist", "genre", "date", "track", "composer")
    frames = [frame(encoding=3, text=TAGS[n]) for frame, n in zip(plain, names, strict=True)]
    frames.append(COMM(encoding=3, lang="eng", desc="", text=TAGS["comment"]))
    frames.append(TXXX(encoding=3, desc="mood", text=CUSTOM["mood"]))
    return frames


def _write_tags(path: str) -> None:
    if path.endswith((".mp3", ".aac")):
        tags = ID3()
        for frame in _id3_frames():
            tags.add(frame)
        tags.save(path)
        return
    audio = mutagen.File(path)
    if path.endswith((".wav", ".aiff", ".aif")):
        if audio.tags is None:
            audio.add_tags()
        for frame in _id3_frames():
            audio.tags.add(frame)
    elif path.endswith(MP4_FAMILY):
        keys = {
            "title": "\xa9nam",
            "artist": "\xa9ART",
            "album": "\xa9alb",
            "album_artist": "aART",
            "genre": "\xa9gen",
            "date": "\xa9day",
            "composer": "\xa9wrt",
            "comment": "\xa9cmt",
        }
        for name, key in keys.items():
            audio[key] = [TAGS[name]]
        audio["trkn"] = [(int(TAGS["track"]), 0)]
    elif path.endswith(".wma"):
        keys = {
            "title": "Title",
            "artist": "Author",
            "album": "WM/AlbumTitle",
            "album_artist": "WM/AlbumArtist",
            "genre": "WM/Genre",
            "date": "WM/Year",
            "track": "WM/TrackNumber",
            "composer": "WM/Composer",
            "comment": "Description",
        }
        for name, key in keys.items():
            audio[key] = [TAGS[name]]
        audio["mood"] = [CUSTOM["mood"]]
    else:  # Vorbis comments: FLAC, Opus, Ogg
        keys = {"album_artist": "albumartist", "track": "tracknumber"}
        for name, value in {**TAGS, **CUSTOM}.items():
            audio[keys.get(name, name)] = [value]
    audio.save()


def _tagged(tmp_path, ext: str, picture: bytes) -> str:
    if ext == ".aif":
        path = str(tmp_path / "take.aif")
        ffmpeg("-f", "lavfi", "-i", "sine=f=440:d=6", "-ac", "2", "-c:a", "pcm_s16be", path)
    else:
        path = _source(tmp_path, ext)
    _write_tags(path)
    _attach(path, picture)
    return path


def _read_tags(path: str) -> dict[str, str]:
    """File and stream tags together: Ogg keeps them on the stream, the others on the file."""
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_format", "-show_streams", "-select_streams", "a"]
        + ["-of", "json", path],
        capture_output=True,
        text=True,
        check=True,
    )
    probed = json.loads(out.stdout)
    tags = {**probed["streams"][0].get("tags", {}), **probed["format"].get("tags", {})}
    if path.endswith(".wma"):  # ffprobe has no common name for WMA's year
        tags["date"] = tags.get("WM/Year")
    return tags


def _assert_tags(src_ext: str, out: str, picture: bytes) -> None:
    expected = dict(TAGS)
    if not src_ext.endswith(MP4_FAMILY) and not out.endswith(MP4_FAMILY):
        expected |= CUSTOM
    tags = _read_tags(out)
    assert {name: tags.get(name) for name in expected} == expected
    assert _covers(out) == [picture]
    assert not any(name.lower() == "metadata_block_picture" for name in tags)


@pytest.mark.parametrize("target", TARGETS)
@pytest.mark.parametrize("ext", [*FORMATS, ".aif"])
def test_compress_keeps_the_tags(db, tmp_path, picture, ext, target):
    src = _tagged(tmp_path, ext, picture)

    _assert_tags(ext, _compress(src, target), picture)


# A stream copy and a re-encode.
@pytest.mark.parametrize("fix", [{"trim_start": 1}, {"channel_op": "mono"}])
@pytest.mark.parametrize("ext", FORMATS)
def test_toolbox_keeps_the_tags(db, tmp_path, picture, ext, fix):
    src = _tagged(tmp_path, ext, picture)
    _catalogue(db, src)

    ok, error = at._toolbox_fix_one(src, fix, False, 1)

    assert ok, error
    _assert_tags(ext, src, picture)


def test_toolbox_keeps_the_info_tags_of_a_wav_without_id3(db, tmp_path):
    src = str(tmp_path / "take.wav")
    ffmpeg("-f", "lavfi", "-i", "sine=d=6", "-metadata", "title=Field notes", src)
    _catalogue(db, src)

    ok, error = at._toolbox_fix_one(src, {"channel_op": "mono"}, False, 1)

    assert ok, error
    assert _read_tags(src)["title"] == "Field notes"
