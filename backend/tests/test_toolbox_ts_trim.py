import subprocess

import pytest

from app.services import toolbox
from tests.audio_samples import ffmpeg, needs_ffmpeg
from tests.samples import FOLDER as SAMPLES

pytestmark = [pytest.mark.media, needs_ffmpeg]


@pytest.fixture(autouse=True)
def db(fs_db, monkeypatch):
    monkeypatch.setattr(toolbox, "SessionLocal", fs_db)
    return fs_db


def _clip(path, gop_s: int) -> str:
    """Each second of the picture has its own brightness, so a frame says where it came from."""
    ffmpeg("-i", SAMPLES / f"seconds-gop{gop_s}.mkv", "-c", "copy", path)
    return str(path)


def _first_luma(path) -> int:
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-frames:v", "1"]
        + ["-vf", "scale=1:1,format=yuv420p", "-f", "rawvideo", "pipe:1"],
        capture_output=True,
        check=True,
    )
    return out.stdout[0]


@pytest.mark.parametrize(("start", "gop_s"), [(13, 2), (13, 10), (43, 10)])
def test_a_ts_trim_between_keyframes_starts_where_asked(tmp_path, start, gop_s):
    src = _clip(tmp_path / "take.ts", gop_s)

    ok, error, final, _ = toolbox._toolbox_fix_one(
        src, {"trim_start": start}, 1, keep_original=False, force_cpu=True
    )

    assert ok, error
    assert _first_luma(final) == pytest.approx(16 + start * 4, abs=1)
