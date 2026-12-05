"""How long a media file really is, read from its packets, and the check that a trim kept what
it should.

A header's length is not always true: an MP3 without a Xing header and a raw AAC stream store
none, so ffprobe guesses one from the bitrate, and the guess can be off by a factor. The walk
copies every packet to ffmpeg's `framecrc` muxer, which lists each one's time and length, so
nothing is decoded. (`-f null` reports only the last packet's start, which is short by that
packet, and by whole seconds for a low frame rate with B-frames.)
"""

import contextlib
import subprocess
import threading

from app.services.common import kill_on_cancel

# How far a trimmed file may differ from "true length minus the trims": a cut lands on a packet
# boundary, so the result may run a little long, but must not be shorter than asked.
_SHORT_TOLERANCE = 0.5
_LONG_TOLERANCE = 1.0


def packet_length(
    path: str, *, video: bool = False, job_id: int | None = None, timeout: float | None = None
) -> float | None:
    """Seconds from the start of `path` to the end of its last packet: the first audio stream,
    or with `video` the first video stream and every audio stream. None when it cannot be read.
    Blocking (reads the whole file). A cancel of `job_id` stops it."""
    maps = ["-map", "0:v:0?", "-map", "0:a?"] if video else ["-map", "0:a:0"]
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", path, *maps, "-c", "copy"]
    try:
        proc = subprocess.Popen(
            [*cmd, "-f", "framecrc", "pipe:1"],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            errors="replace",
        )
    except OSError:
        return None
    timer = threading.Timer(timeout, proc.kill) if timeout else None
    if timer:
        timer.start()
    time_bases: dict[str, float] = {}
    end: float | None = None
    watch = kill_on_cancel(proc, job_id) if job_id is not None else contextlib.nullcontext()
    try:
        with watch:
            for line in proc.stdout:
                if line.startswith("#tb "):  # "#tb 0: 1/44100"
                    stream, _, ratio = line[4:].partition(":")
                    top, _, bottom = ratio.strip().partition("/")
                    time_bases[stream] = int(top) / int(bottom)
                    continue
                if line.startswith("#"):
                    continue
                # stream, dts, pts, duration, size, checksum
                fields = [f.strip() for f in line.split(",", 4)]
                dts, pts, duration = (int(f) for f in fields[1:4])
                at = pts if pts > -(2**62) else dts  # a packet may carry no pts
                stop = (at + max(duration, 0)) * time_bases[fields[0]]
                end = stop if end is None else max(end, stop)
            proc.wait()
    except (ValueError, KeyError, IndexError, ZeroDivisionError):
        return None
    finally:
        if timer:
            timer.cancel()
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        proc.stdout.close()
    return end if proc.returncode == 0 and end is not None and end > 0 else None


def length_moved(before: float | None, after: float | None) -> bool:
    """True when a stored length was replaced by a clearly different one, so whatever was built
    against the old one (a waveform) is wrong."""
    return before is not None and after is not None and abs(before - after) > 1.0


def trim_mismatch(
    source_length: float,
    output_length: float | None,
    trim_start: float,
    trim_end: float,
    *,
    extra: float = 0.0,
) -> str | None:
    """A message when a trimmed file is not as long as was asked, else None. `extra` is how much
    longer it may also be (a stream-copy video trim starts at the keyframe before)."""
    if output_length is None:
        return "The trimmed file could not be read, so the original was left untouched"
    expected = source_length - trim_start - trim_end
    if expected - _SHORT_TOLERANCE <= output_length <= expected + _LONG_TOLERANCE + extra:
        return None
    return (
        f"The trimmed file came out {output_length:.0f} s long instead of about "
        f"{expected:.0f} s, so the original was left untouched"
    )
