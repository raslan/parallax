"""Cover art and attachments survive Toolbox, Compress and Splice, run with real ffmpeg on
generated media. "Survive" means the same bytes, stored the same way (an attached picture or a
Matroska attachment, not an ordinary video track a later cut would empty)."""

import json
import subprocess

import pytest

import app.services.compressor as compressor
import app.services.splice as sp
import app.services.toolbox as tb
from app.services.retry_cpu import software_encoder

_FONT = b"not really a font"


def _ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *map(str, args)], check=True)


def _probe(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return json.loads(out)


def _tags(stream):
    return {k.lower(): v for k, v in (stream.get("tags") or {}).items()}


def _is_picture(stream):
    return stream["codec_type"] == "video" and (
        bool(stream["disposition"]["attached_pic"]) or "mimetype" in _tags(stream)
    )


def _covers(path, tmp_path):
    """Each cover as `(attached_pic, width, height, bytes)`."""
    found = []
    for s in _probe(path)["streams"]:
        if _is_picture(s):
            out = tmp_path / "extracted.bin"
            out.unlink(missing_ok=True)
            _ffmpeg(
                "-i", path, "-map", f"0:{s['index']}", "-c", "copy", "-frames:v", "1",
                "-f", "image2", "-update", "1", out,
            )  # fmt: skip
            data = out.read_bytes() if out.exists() else b""
            found.append((s["disposition"]["attached_pic"], s["width"], s["height"], data))
    return found


def _picture(path):
    return next(
        s for s in _probe(path)["streams"] if s["codec_type"] == "video" and not _is_picture(s)
    )


def _fonts(path):
    streams = _probe(path)["streams"]
    return [_tags(s)["filename"] for s in streams if s["codec_type"] == "attachment"]


def _jpeg(tmp_path, name, color):
    path = tmp_path / name
    _ffmpeg("-f", "lavfi", "-i", f"color={color}:s=64x48", "-frames:v", "1", path)
    return path


def _video(path, cover=None, seconds=10):
    """320x240, a keyframe every 2 s, one audio track and one subtitle; with `cover`, a cover
    picture, and in Matroska a font attachment too."""
    srt = path.parent / "s.srt"
    at = 6 if seconds > 7 else 0  # inside what the trims keep, and inside a short clip
    srt.write_text(f"1\n00:00:0{at},000 --> 00:00:0{at + 1},000\nhi\n")
    mkv = path.suffix == ".mkv"
    plain = path.with_name(f"plain-{path.name}")
    _ffmpeg(
        "-f", "lavfi", "-i", f"testsrc=d={seconds}:s=320x240:r=24",
        "-f", "lavfi", "-i", f"sine=d={seconds}", "-i", srt,
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "48", "-keyint_min", "48",
        "-sc_threshold", "0", "-c:a", "aac", "-c:s", "srt" if mkv else "mov_text",
        "-metadata", "title=Source title", plain,
    )  # fmt: skip
    if cover is None:
        plain.rename(path)
    elif mkv:
        font = path.parent / "f.ttf"
        font.write_bytes(_FONT)
        _ffmpeg(
            "-i", plain, "-map", "0", "-c", "copy",
            "-attach", cover, "-metadata:s:t:0", "mimetype=image/jpeg",
            "-metadata:s:t:0", "filename=cover.jpg",
            "-attach", font, "-metadata:s:t:1", "mimetype=application/x-truetype-font",
            path,
        )  # fmt: skip
        plain.unlink()
    else:
        _ffmpeg(
            "-i", plain, "-i", cover, "-map", "0", "-map", "1", "-c", "copy",
            "-disposition:v:1", "attached_pic", path,
        )  # fmt: skip
        plain.unlink()
    return path


@pytest.fixture(autouse=True)
def _software_encoders(monkeypatch):
    monkeypatch.setattr(
        tb, "encoder_for_codec", lambda codec: software_encoder(tb.codec_for_source(codec))
    )
    monkeypatch.setattr(sp, "_resolve_encoder", software_encoder)


def _fix(path, **settings):
    notes = []
    ok, err, final, _gpu = tb._toolbox_fix_one(
        str(path),
        settings,
        job_id=99,
        note_cb=lambda msg, level="info": notes.append((level, msg)),
        keep_original=False,
    )
    assert ok, err
    return final, notes


_FIXES = {
    "trim-copy": ({"trim_start": 4.0, "trim_end": 2.0}, 4.0),
    "trim-reencode": ({"trim_start": 5.0}, 5.0),
    "rotate": ({"rotate_deg": 90}, 10.0),
    "rotate-and-trim": ({"rotate_deg": 270, "trim_start": 5.0}, 5.0),
    "audio": ({"audio_channel": "left", "normalize": True, "faststart": True}, 10.0),
    "sync": ({"sync_offset_ms": 200.0}, 10.2),
}


@pytest.mark.parametrize("ext", ["mp4", "mkv"])
@pytest.mark.parametrize("fix", list(_FIXES))
def test_toolbox_keeps_cover_and_attachments(tmp_path, ext, fix):
    settings, length = _FIXES[fix]
    src = _video(tmp_path / f"in.{ext}", cover=_jpeg(tmp_path, "c.jpg", "red"))
    before = _covers(src, tmp_path)
    assert len(before) == 1 and before[0][3]

    final, _notes = _fix(src, **settings)

    assert _covers(final, tmp_path) == before  # not rotated, cropped or re-encoded
    assert _fonts(final) == (["f.ttf"] if ext == "mkv" else [])
    out = _probe(final)
    assert [s["codec_type"] for s in out["streams"]].count("audio") == 1
    assert [s["codec_type"] for s in out["streams"]].count("subtitle") == 1
    assert out["format"]["tags"]["title"] == "Source title"
    assert float(out["format"]["duration"]) == pytest.approx(length, abs=0.5)
    picture = _picture(final)
    rotated = "rotate_deg" in settings
    assert (picture["width"], picture["height"]) == ((240, 320) if rotated else (320, 240))


def test_toolbox_cover_survives_one_fix_after_another(tmp_path):
    src = _video(tmp_path / "in.mkv", cover=_jpeg(tmp_path, "c.jpg", "red"))
    before = _covers(src, tmp_path)

    _fix(src, rotate_deg=180)
    _fix(src, trim_start=4.0)

    assert _covers(src, tmp_path) == before
    assert _fonts(src) == ["f.ttf"]


def test_toolbox_leaves_the_cover_out_of_mov_and_says_so(tmp_path):
    # ffmpeg's MOV muxer takes an attached picture and writes nothing.
    mp4 = _video(tmp_path / "in.mp4", cover=_jpeg(tmp_path, "c.jpg", "red"))
    src = tmp_path / "in.mov"
    mp4.rename(src)  # an MP4 named .mov still reads its cover

    final, notes = _fix(src, rotate_deg=90)

    assert _covers(final, tmp_path) == []
    assert any(level == "warning" and "cover" in msg for level, msg in notes)


def test_toolbox_still_fixes_an_mp4_with_a_timecode_track(tmp_path):
    # ffmpeg cannot copy a timecode data track into .mp4: mapping it would fail the whole fix.
    plain = _video(tmp_path / "plain.mp4")
    src = tmp_path / "in.mp4"
    _ffmpeg("-i", plain, "-map", "0", "-c", "copy", "-timecode", "00:00:00:00", src)
    assert "data" in [s["codec_type"] for s in _probe(src)["streams"]]

    final, _notes = _fix(src, rotate_deg=90)

    assert _picture(final)["width"] == 240


def test_compress_keeps_a_matroska_cover_as_an_attachment(tmp_path):
    src = _video(tmp_path / "in.mkv", cover=_jpeg(tmp_path, "c.jpg", "red"), seconds=2)
    before = _covers(src, tmp_path)

    ok, err, final, _gpu = compressor._compress_one(
        str(src), "hevc", 35, "ultrafast", job_id=99, keep_original=False, encoder="libx265"
    )

    assert ok, err
    assert _covers(final, tmp_path) == before
    assert _fonts(final) == ["f.ttf"]
    assert _picture(final)["codec_name"] == "hevc"


def _merge(tmp_path, paths, verdict, notes=None):
    settings = {
        "output_name": "joined",
        "chapters": True,
        "verdict": verdict,
        "reencode": {"codec": "h264", "crf": 28, "speed": "ultrafast"}
        if verdict == "reencode"
        else None,
        "reference_index": 0,
    }
    return sp.perform_merge(
        [1, 2],
        [str(p) for p in paths],
        settings,
        lambda f: None,
        lambda: False,
        lambda msg, level="info": None if notes is None else notes.append((level, msg)),
    )


def _two_clips(tmp_path, ext, first_cover=True):
    red, blue = _jpeg(tmp_path, "red.jpg", "red"), _jpeg(tmp_path, "blue.jpg", "blue")
    a = _video(tmp_path / f"a.{ext}", cover=red if first_cover else None, seconds=2)
    b = _video(tmp_path / f"b.{ext}", cover=blue, seconds=2)
    return a, b


@pytest.mark.parametrize("ext", ["mp4", "mkv"])
@pytest.mark.parametrize("verdict", ["copy", "reencode"])
def test_splice_keeps_the_first_files_cover(tmp_path, ext, verdict):
    a, b = _two_clips(tmp_path, ext)
    before = _covers(a, tmp_path)

    final = _merge(tmp_path, [a, b], verdict)

    assert _covers(final, tmp_path) == before
    out = _probe(final)
    assert float(out["format"]["duration"]) == pytest.approx(4.0, abs=0.5)
    assert out["format"].get("tags", {}).get("title") is None
    picture = _picture(final)
    assert (picture["codec_name"], picture["width"]) == ("h264", 320)


def test_hevc_tag_goes_on_the_picture_not_the_cover(tmp_path):
    a, b = _two_clips(tmp_path, "mp4")
    before = _covers(a, tmp_path)
    settings = {
        "output_name": "joined",
        "chapters": False,
        "verdict": "reencode",
        "reencode": {"codec": "hevc", "crf": 35, "speed": "ultrafast"},
    }

    merged = sp.perform_merge([1, 2], [str(a), str(b)], settings, lambda f: None, lambda: False)

    assert _covers(merged, tmp_path) == before
    assert _picture(merged)["codec_tag_string"] == "hvc1"

    # Then a Toolbox re-encode of that HEVC file.
    final, _notes = _fix(merged, rotate_deg=90)

    assert _covers(final, tmp_path) == before
    assert _picture(final)["codec_tag_string"] == "hvc1"


@pytest.mark.parametrize("verdict", ["copy", "reencode"])
def test_splice_takes_no_cover_from_a_later_file(tmp_path, verdict):
    a, b = _two_clips(tmp_path, "mp4", first_cover=False)

    final = _merge(tmp_path, [a, b], verdict)

    assert _covers(final, tmp_path) == []


def test_splice_leaves_the_cover_out_of_mov_and_says_so(tmp_path):
    a, b = _two_clips(tmp_path, "mp4")
    mov_a, mov_b = a.rename(tmp_path / "a.mov"), b.rename(tmp_path / "b.mov")
    notes = []

    final = _merge(tmp_path, [mov_a, mov_b], "copy", notes)

    assert _covers(final, tmp_path) == []
    assert any(level == "warning" and "cover" in msg for level, msg in notes)
