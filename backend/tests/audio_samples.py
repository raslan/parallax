"""Generated audio for the length and playback tests. A file without a length header is built from
two segments of very different bitrate, so a length guessed from the bitrate is far from the
truth, whichever segment comes first."""

import shutil
import subprocess

import pytest

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg missing")

# Seconds of each segment; the whole file is their sum (plus a few packets of encoder padding).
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
    """An MP3 with no Xing/Info header: ffprobe and browsers guess its length."""
    codec = ["-c:a", "libmp3lame", "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3"]
    return _two_bitrates(path, codec, "320k", "32k")


def raw_aac(path) -> str:
    """A raw ADTS AAC stream, which stores no length at all."""
    return _two_bitrates(path, ["-c:a", "aac", "-f", "adts"], "256k", "24k")


def tone(path, seconds: float = 5, *codec) -> str:
    ffmpeg("-f", "lavfi", "-i", f"sine=f=440:d={seconds}", *codec, path)
    return str(path)


def stated_length(path) -> float:
    """The length the file's header states (or ffprobe's guess): what a player would show."""
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True,
        text=True,
        check=True,
    )
    return float(out.stdout.strip())
