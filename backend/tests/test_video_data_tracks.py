"""Data tracks (camera timecode, telemetry, phone metadata) through Compress and Toolbox, run
with real ffmpeg on generated media. "Kept" means the output track still says what it is: ffmpeg's
MOV muxer takes a track it does not know and writes it without its description."""

import json
import subprocess

import pytest

import app.services.compressor as compressor
import app.services.toolbox as tb


def _ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *map(str, args)], check=True)


def _data_tags(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "d"]
        + ["-show_entries", "stream=codec_tag_string", "-of", "json", str(path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return [s["codec_tag_string"] for s in json.loads(out)["streams"]]


def _data_packets(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "d:0"]
        + ["-show_entries", "packet=size", "-of", "csv=p=0", str(path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return len(out.split())


def _camera_file(path, track, seconds=2):
    """A clip with a keyframe every 2 s carrying one data track: `tmcd` (timecode), `gpmd` (GoPro
    telemetry, one packet a second) or `mebx` (iPhone metadata). Written as MP4 or MOV and then
    given `path`'s name."""
    tmp = path.parent
    plain = tmp / "plain.mp4"
    _ffmpeg(
        "-f", "lavfi", "-i", f"testsrc=d={seconds}:s=128x96:r=10",
        "-f", "lavfi", "-i", f"sine=d={seconds}",
        "-c:v", "libx264", "-g", "20", "-c:a", "aac", "-shortest", plain,
    )  # fmt: skip
    built = tmp / "built.mov"
    if track == "tmcd":
        _ffmpeg("-i", plain, "-map", "0", "-c", "copy", "-timecode", "01:00:00:00", built)
    else:
        packets = tmp / "packets.bin"
        packets.write_bytes(b"telemetry!" * seconds)
        _ffmpeg(
            "-i", plain, "-f", "data", "-raw_packet_size", "10", "-i", packets,
            "-map", "0", "-map", "1", "-c", "copy", "-tag:d", "gpmd",
            "-bsf:d", "setts=pts=N/TB:dts=N/TB:duration=1/TB", built,
        )  # fmt: skip
        if track == "mebx":  # ffmpeg writes no mebx track, so rename the telemetry one
            built.write_bytes(built.read_bytes().replace(b"gpmd", b"mebx"))
    built.rename(path)
    assert _data_tags(path) == [track]
    return path


def _compress(path):
    notes = []
    ok, err, final, _gpu = compressor._compress_one(
        str(path),
        "h264",  # an .m4v stays .m4v only for H.264
        35,
        "ultrafast",
        job_id=99,
        keep_original=False,
        encoder="libx264",
        note_cb=lambda level, msg: notes.append((level, msg)),
    )
    assert ok, err
    return final, [msg for level, msg in notes if level == "warning"]


# (container, track) -> whether the output still has it
_HELD = {
    (".mp4", "tmcd"): True,  # the muxer writes it again from the picture's timecode
    (".mp4", "gpmd"): True,
    (".mp4", "mebx"): False,
    (".m4v", "tmcd"): False,
    (".m4v", "gpmd"): False,
    (".m4v", "mebx"): False,
    (".mov", "tmcd"): True,
    (".mov", "gpmd"): True,
    (".mov", "mebx"): False,
    (".mkv", "tmcd"): False,
    (".mkv", "gpmd"): False,
    (".mkv", "mebx"): False,
}


@pytest.mark.parametrize("ext, track", _HELD)
def test_compress_keeps_the_data_tracks_the_container_holds_and_names_the_rest(
    tmp_path, ext, track
):
    src = _camera_file(tmp_path / f"in{ext}", track)

    final, warnings = _compress(src)

    held = _HELD[ext, track]
    assert _data_tags(final) == ([track] if held else [])
    named = [w for w in warnings if w.startswith("data stream")]
    assert len(named) == (0 if held else 1), warnings
    if not held:
        assert track in named[0] and ext in named[0]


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
    return final, [msg for level, msg in notes if level == "warning"]


@pytest.mark.parametrize("ext, track", _HELD)
def test_toolbox_keeps_the_data_tracks_the_container_holds_and_names_the_rest(tmp_path, ext, track):
    src = _camera_file(tmp_path / f"in{ext}", track)

    final, warnings = _fix(src, rotate_deg=90)

    held = _HELD[ext, track]
    assert _data_tags(final) == ([track] if held else [])
    named = [w for w in warnings if w.startswith("data stream")]
    assert len(named) == (0 if held else 1), warnings


# fix -> seconds of telemetry the output still covers
_FIXES = {
    "trim-copy": ({"trim_start": 4.0, "trim_end": 2.0}, 4),
    "trim-reencode": ({"trim_start": 5.0}, 5),
    "audio": ({"audio_channel": "left", "normalize": True, "faststart": True}, 10),
    "sync": ({"sync_offset_ms": 200.0}, 10),
}


@pytest.mark.parametrize("ext", [".mp4", ".mov"])
@pytest.mark.parametrize("fix", _FIXES)
def test_toolbox_fixes_carry_the_telemetry_of_the_part_they_keep(tmp_path, ext, fix):
    settings, seconds = _FIXES[fix]
    src = _camera_file(tmp_path / f"in{ext}", "gpmd", seconds=10)

    final, _warnings = _fix(src, **settings)

    assert _data_tags(final) == ["gpmd"]
    assert _data_packets(final) == pytest.approx(seconds, abs=1)


@pytest.mark.parametrize("fix", _FIXES)
def test_toolbox_fixes_keep_a_mov_timecode_track(tmp_path, fix):
    src = _camera_file(tmp_path / "in.mov", "tmcd", seconds=10)

    final, _warnings = _fix(src, **_FIXES[fix][0])

    assert _data_tags(final) == ["tmcd"]
