import shutil
import subprocess

import pytest

from tests.samples import sample

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg missing")

HEADERLESS_S = 30


def ffmpeg(*args) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-y", *map(str, args)], check=True)


def headerless_mp3(path) -> str:
    return sample("headerless.mp3", path)


def raw_aac(path) -> str:
    return sample("headerless.aac", path)


def tone(path, seconds: float = 5, *codec) -> str:
    ffmpeg("-f", "lavfi", "-i", f"sine=f=440:d={seconds}", *codec, path)
    return str(path)


def stated_length(path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True,
        text=True,
        check=True,
    )
    return float(out.stdout.strip())
