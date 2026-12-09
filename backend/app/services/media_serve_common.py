"""Serving a media file to a browser: what Organize and Observatory both need.

Browsers play most audio directly; the rest (WMA, AIFF, ALAC, ...) is converted to MP3. Each
caller decides how to hand the result over (Organize streams it live, Observatory caches a file
so the player can seek); this module owns the format list and the ffmpeg command.
"""

import contextlib
import os
import subprocess
from collections.abc import Iterator

# Chrome, Firefox and Safari play these in an <audio> element; everything else is converted.
NATIVE_AUDIO_EXTENSIONS = frozenset(
    {".mp3", ".m4a", ".m4b", ".aac", ".ogg", ".oga", ".opus", ".wav", ".flac"}
)

_MP3_ARGS = ["-vn", "-c:a", "libmp3lame", "-b:a", "192k"]


def is_native_audio(path: str) -> bool:
    return os.path.splitext(path)[1].lower() in NATIVE_AUDIO_EXTENSIONS


def stream_audio_mp3(path: str) -> Iterator[bytes]:
    """Yield an on-the-fly MP3 conversion of ``path`` (ffmpeg stdout)."""
    proc = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-i", path, *_MP3_ARGS, "-f", "mp3", "pipe:1"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    try:
        assert proc.stdout is not None  # noqa: S101 - narrows the type: stdout is a pipe
        while chunk := proc.stdout.read(64 * 1024):
            yield chunk
    finally:
        proc.kill()
        proc.wait()
        if proc.stdout:
            proc.stdout.close()


def convert_to_mp3(src: str, tmp: str) -> bool:
    """Convert ``src`` to an MP3 file at ``tmp``. True when ffmpeg succeeded and wrote data.
    Blocking (a long recording takes a while); the caller moves ``tmp`` into place."""
    return _write_file(src, tmp, [*_MP3_ARGS, "-f", "mp3"])


def remux_audio(src: str, tmp: str, args: list[str]) -> bool:
    """Copy the first audio stream of ``src``, not re-encoded, into the container ``args`` name,
    keeping the tags and chapters. Same result contract as ``convert_to_mp3``."""
    return _write_file(
        src, tmp, ["-map", "0:a:0", "-map_chapters", "0", "-c", "copy", *args], timeout=300
    )


def _write_file(src: str, tmp: str, args: list[str], timeout: float | None = None) -> bool:
    try:
        done = subprocess.run(
            ["ffmpeg", "-v", "error", "-nostdin", "-y", "-i", src, *args, tmp],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
            timeout=timeout,
        )
        ok = done.returncode == 0 and os.path.getsize(tmp) > 0
    except (OSError, subprocess.TimeoutExpired):
        ok = False
    if not ok:
        with contextlib.suppress(OSError):
            os.remove(tmp)
    return ok
