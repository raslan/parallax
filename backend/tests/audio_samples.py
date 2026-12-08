import shutil
import subprocess

import pytest

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg missing")

LOUD_S, QUIET_S = 6, 24
HEADERLESS_S = LOUD_S + QUIET_S


def ffmpeg(*args) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-y", *map(str, args)], check=True)


def _segment(path, source: str, codec: list[str]) -> bytes:
    ffmpeg("-f", "lavfi", "-i", source, *codec, path)
    data = path.read_bytes()
    path.unlink()
    return data


def _two_bitrates(path, codec: list[str], loud_rate: str, quiet_rate: str) -> str:
    part = path.with_name(f"part{path.suffix}")
    loud = _segment(part, f"anoisesrc=d={LOUD_S}:r=44100:seed=1", [*codec, "-b:a", loud_rate])
    quiet = _segment(part, f"sine=f=440:d={QUIET_S}:r=44100", [*codec, "-b:a", quiet_rate])
    path.write_bytes(loud + quiet)
    return str(path)


def headerless_mp3(path) -> str:
    codec = ["-c:a", "libmp3lame", "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3"]
    return _two_bitrates(path, codec, "320k", "32k")


def raw_aac(path) -> str:
    return _two_bitrates(path, ["-c:a", "aac", "-f", "adts"], "256k", "24k")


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
