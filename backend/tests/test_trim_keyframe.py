"""A video trim whose start is on, just before or just after a keyframe works, keeps everything
that was asked for, and starts no earlier than the keyframe it should.

Each source frame's brightness says which frame it is, so what a player shows of the result can be
read back. Real ffmpeg on generated media."""

import subprocess

import pytest

from app.services import media_length
from app.services import toolbox as tb
from tests.audio_samples import ffmpeg, needs_ffmpeg

pytestmark = needs_ffmpeg

FPS, SECONDS, SIZE = 10, 12, 64
FRAMES = FPS * SECONDS

_GOP = ["-g", FPS * 2, "-keyint_min", FPS * 2]  # a keyframe every 2 s
_X264 = [*_GOP, "-sc_threshold", "0", "-c:v", "libx264", "-crf", "10", "-c:a", "aac"]
_VP9 = [*_GOP, "-c:v", "libvpx-vp9", "-crf", "10", "-b:v", "0", "-c:a", "libopus"]
# mpeg4 reads the threshold the other way round: 0 would make every frame a keyframe.
_MPEG4 = [*_GOP, "-sc_threshold", "1000000000", "-c:v", "mpeg4", "-q:v", "2", "-c:a", "libmp3lame"]
SOURCES = {
    "mkv-bframes": ("mkv", [*_X264, "-bf", "2"]),
    "mkv": ("mkv", [*_X264, "-bf", "0"]),
    "mkv-late-start": ("mkv", [*_X264, "-bf", "2", "-output_ts_offset", "7"]),
    "webm": ("webm", _VP9),
    "avi": ("avi", _MPEG4),
    "avi-bframes": ("avi", [*_MPEG4, "-bf", "2"]),
    "mp4-bframes": ("mp4", [*_X264, "-bf", "2"]),
    "mp4": ("mp4", [*_X264, "-bf", "0"]),
}


def _make(path, codec) -> None:
    ffmpeg(
        "-f", "lavfi", "-i",
        f"color=black:s={SIZE}x{SIZE}:r={FPS}:d={SECONDS},format=yuv420p,"
        "geq=lum='8+2*N':cb=128:cr=128",
        "-f", "lavfi", "-i", f"anoisesrc=d={SECONDS}:seed=5",
        *codec, path,
    )  # fmt: skip


def _frames(path) -> list[tuple[float, bool]]:
    """(time as `-ss` counts it, is a keyframe) for every source frame."""
    out = subprocess.run(
        [
            "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
            "format=start_time:frame=best_effort_timestamp_time,pkt_dts_time,key_frame",
            "-of", "compact", path,
        ],
        capture_output=True,
        check=True,
        text=True,
    ).stdout.splitlines()  # fmt: skip
    rows = [dict(f.split("=", 1) for f in line.split("|")[1:] if "=" in f) for line in out]
    start = max(0.0, next(float(r["start_time"]) for r in rows if "start_time" in r))
    frames = []
    for r in rows:
        if "key_frame" in r:
            at = r["best_effort_timestamp_time"]
            if at == "N/A":  # the last frame out of an AVI with B-frames has no time at all
                time = frames[-1][0] + 1 / FPS
            else:
                time = float(at) - start
            frames.append((round(time, 3), r["key_frame"] == "1"))
    return frames


@pytest.fixture(scope="module")
def sources(tmp_path_factory):
    folder = tmp_path_factory.mktemp("keyframes")
    made = {}
    for name, (extension, codec) in SOURCES.items():
        path = folder / f"{name}.{extension}"
        _make(path, codec)
        made[name] = path
    return made


def _shown(path) -> list[int]:
    """The source frame numbers a player shows, in order (an edit list is honoured)."""
    raw = subprocess.run(
        [
            "ffmpeg", "-v", "error", "-nostdin", "-i", str(path), "-map", "0:v:0",
            "-fps_mode", "passthrough", "-pix_fmt", "yuv420p", "-f", "rawvideo", "-",
        ],
        capture_output=True,
        check=True,
    ).stdout  # fmt: skip
    luma, frame = SIZE * SIZE, SIZE * SIZE * 3 // 2
    return [round((sum(raw[i : i + luma]) / luma - 8) / 2) for i in range(0, len(raw), frame)]


def _trim(src, tmp_path, start, end):
    copy = tmp_path / src.name
    copy.write_bytes(src.read_bytes())
    notes = []
    ok, error, final, _gpu = tb._toolbox_fix_one(
        str(copy),
        {"trim_start": start, "trim_end": end},
        1,
        keep_original=False,
        note_cb=notes.append,
    )
    assert ok, error
    return final, any("re-encoding" in n for n in notes)


def test_the_frame_numbers_can_be_read_back(sources):
    for path in sources.values():
        assert _shown(path) == list(range(FRAMES))


@pytest.mark.parametrize("end", [0, 3])
@pytest.mark.parametrize("offset", [0.0, -0.1, 0.1], ids=["on", "before", "after"])
@pytest.mark.parametrize("name", sorted(SOURCES))
def test_a_trim_around_a_keyframe(sources, tmp_path, name, offset, end):
    src = sources[name]
    frames = _frames(str(src))
    key = min((i for i, (_, k) in enumerate(frames) if k), key=lambda i: abs(frames[i][0] - 4))
    start = round(frames[key][0] + offset, 3)
    total = media_length.packet_length(str(src), video=True)

    final, reencoded = _trim(src, tmp_path, start, end)

    asked_first = next(i for i, (t, _) in enumerate(frames) if t >= start - 0.001)
    asked_last = max(i for i, (t, _) in enumerate(frames) if t < total - end - 0.05)
    # AVI with B-frames states decode times only, so which frame sits at a time is good to one.
    slack = 1 if name == "avi-bframes" else 0
    shown = _shown(final)
    # Nothing missing inside what was asked (a copy may add odd B-frames after it).
    kept = [i for i in shown if i <= asked_last]
    assert kept == list(range(shown[0], shown[0] + len(kept)))
    # Never cuts more than asked.
    assert shown[0] <= asked_first + slack and shown[-1] >= asked_last - slack
    assert shown[-1] <= asked_last + 6
    if reencoded:
        assert shown[0] >= asked_first - 1 - slack
    else:
        # A copy starts on the keyframe asked for; MP4 may hide the frames before the point.
        assert key <= shown[0] <= asked_first
    # A copy is used wherever there is a keyframe to start on (packets with no times: never).
    if name != "avi-bframes":
        assert reencoded == (offset < 0)


@pytest.mark.parametrize("start", [4.0, 4.05])
def test_a_close_following_keyframe_is_not_jumped_to(tmp_path, start):
    """Every frame a keyframe: aiming the whole margin past would drop what was to be kept."""
    src = tmp_path / "dense" / "a.mkv"
    src.parent.mkdir()
    _make(src, ["-c:v", "libx264", "-crf", "10", "-g", "1", "-c:a", "aac"])
    final, _ = _trim(src, tmp_path, start, 0)
    assert 39 <= _shown(final)[0] <= 41 and _shown(final)[0] <= round(start * FPS + 0.4)
