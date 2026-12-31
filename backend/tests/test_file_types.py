"""Every file type the scanners pick up, through the real tools once: read it, then edit a tag."""

import json

import pytest

from app.services import (
    audio_scanner,
    organize_tag_plan,
    organize_tag_write,
    organize_tags,
    scanner,
)
from tests.samples import sample

READ_ONLY = {".ts", ".m2ts", ".mts", ".vob", ".mpg", ".mpeg", ".aac"}
VIDEO = {
    ".mkv": ("rich.mkv", 4, "h264"),
    ".mp4": ("two-tracks.mp4", 4, "h264"),
    ".mov": ("two-tracks.mov", 4, "h264"),
    ".webm": ("numbered.webm", 12, "vp9"),
    ".avi": ("numbered.avi", 12, "mpeg4"),
    ".wmv": ("picture.wmv", 2, "wmv2"),
    ".flv": ("picture.flv", 2, "flv1"),
    ".m4v": ("picture.m4v", 2, "h264"),
    ".3gp": ("picture.3gp", 2, "h264"),
    ".ts": ("picture.ts", 2, "h264"),
    ".m2ts": ("picture.m2ts", 2, "h264"),
    ".mts": ("picture.m2ts", 2, "h264"),
    **dict.fromkeys((".vob", ".mpg", ".mpeg"), ("picture.vob", 2, "mpeg2video")),
}
AUDIO = {
    ".mp3": ("sound.mp3", "mp3"),
    ".m4a": ("sound.m4a", "aac"),
    ".m4b": ("sound.m4a", "aac"),
    ".aac": ("sound.aac", "aac"),
    ".opus": ("sound.opus", "opus"),
    ".ogg": ("sound.ogg", "vorbis"),
    ".oga": ("sound.ogg", "vorbis"),
    ".flac": ("sound.flac", "flac"),
    ".wav": ("sound.wav", "pcm_s16le"),
    ".wma": ("sound.wma", "wmav2"),
    ".aiff": ("sound.aiff", "pcm_s16be"),
    ".aif": ("sound.aiff", "pcm_s16be"),
}
# Scanned, but too rare to keep a sample of until someone has a real file.
NO_SAMPLE = {".rmvb", ".divx", ".ogv", ".alac"}


def test_every_scanned_type_has_a_sample_or_a_reason():
    scanned = scanner.VIDEO_EXTENSIONS | audio_scanner.AUDIO_EXTENSIONS
    assert scanned == VIDEO.keys() | AUDIO.keys() | NO_SAMPLE


@pytest.mark.media
@pytest.mark.parametrize("ext", VIDEO)
def test_a_video_type_is_read(tmp_path, ext):
    name, seconds, codec = VIDEO[ext]

    found = scanner.probe_metadata(sample(name, tmp_path / f"a{ext}"))

    assert found["probe_ok"]
    assert found["duration"] == pytest.approx(seconds, abs=0.2)
    assert found["codec_name"] == codec
    assert found["file_width"] and found["file_height"]
    assert json.loads(found["audio_tracks"])


@pytest.mark.media
@pytest.mark.parametrize("ext", AUDIO)
def test_an_audio_type_is_read(tmp_path, ext):
    name, codec = AUDIO[ext]

    found = audio_scanner.probe_audio_metadata(sample(name, tmp_path / f"a{ext}"))

    assert found["duration"] == pytest.approx(4, abs=0.2)
    assert found["codec_name"] == codec


_KNOWN = pytest.mark.xfail(strict=True, reason="RAS-274: a tag a MOV already has cannot be changed")


@pytest.mark.media
@pytest.mark.parametrize(
    "ext", [pytest.param(e, marks=_KNOWN if e == ".mov" else ()) for e in (*VIDEO, *AUDIO)]
)
def test_a_title_can_be_saved_or_the_type_is_read_only(tmp_path, ext):
    path = sample((VIDEO.get(ext) or AUDIO[ext])[0], tmp_path / f"a{ext}")
    if ext in READ_ONLY:
        assert not organize_tag_plan.plan_one(path).writable
        return

    result = organize_tag_write.apply_one(path, {"title": "New title"})

    assert result.status == "written", result.message
    assert organize_tags.read_tags(path, full=True)["fields"]["title"] == "New title"
