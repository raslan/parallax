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
from collections.abc import Mapping, Sequence

from app.services.common import kill_on_cancel

# How far a trimmed file may differ from "true length minus the trims": a cut lands on a packet
# boundary, so the result may run a little long, but must not be shorter than asked.
_SHORT_TOLERANCE = 0.5
_LONG_TOLERANCE = 1.0
_CUT_SHORT_TOLERANCE = 2.0
_KEYFRAME_TOLERANCE = 0.5  # how far before the asked start a stream-copy trim may begin


def packet_length(
    path: str,
    *,
    video: bool = False,
    audio: Sequence[int] | None = None,
    job_id: int | None = None,
    timeout: float | None = None,
) -> float | None:
    """Seconds from the start of `path` to the end of its last packet: the `audio` streams
    (numbered among the audio streams; the first when not given), or with `video` the first video
    stream and the `audio` streams (every one when not given). None when it cannot be read.
    Blocking (reads the whole file). A cancel of `job_id` stops it."""
    if audio is None:
        wanted = ["v:0?", "a?"] if video else ["a:0"]
    else:
        wanted = [*(["v:0?"] if video else []), *(f"a:{n}" for n in audio)]
    maps = [a for spec in wanted for a in ("-map", f"0:{spec}")]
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
                if line.startswith("#tb "):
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


def cut_short(
    src: str,
    out: str,
    *,
    video: bool = False,
    source_audio: Sequence[int] | None = None,
    less: float = 0.0,
    job_id: int | None = None,
) -> str | None:
    """A message when a rewritten file lost part of `src`, else None: ffmpeg ends well when a read
    fails partway. `source_audio` limits which of `src`'s audio tracks count, when some were
    removed on purpose, and `less` is how much shorter it may be. Blocking (reads both)."""
    source = packet_length(src, video=video, audio=source_audio, job_id=job_id)
    if source is None:
        return None  # nothing to compare with
    written = packet_length(out, video=video, job_id=job_id)
    if written is None:
        return "The new file could not be read, so the original was left untouched"
    if written >= source - less - _CUT_SHORT_TOLERANCE:
        return None
    return (
        f"The new file came out {written:.0f} s long instead of about {source:.0f} s, "
        "so the original was left untouched"
    )


def mix_short(
    src: str, sources: Sequence[int], out: str, mixed: int, *, job_id: int | None = None
) -> str | None:
    """A message unless audio stream `mixed` of `out` runs as long as the longest of the
    `sources` of `src` it was mixed from. Blocking (reads both)."""
    longest = packet_length(src, audio=sources, job_id=job_id)
    written = packet_length(out, audio=(mixed,), job_id=job_id)
    if longest is None or written is None:
        return "The combined track could not be checked, so the original was left untouched"
    if written >= longest - _SHORT_TOLERANCE:
        return None
    return (
        f"The combined track came out {written:.0f} s long instead of about {longest:.0f} s, "
        "so the original was left untouched"
    )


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
    what: str = "trimmed",
) -> str | None:
    """A message when a trimmed file is not as long as was asked, else None. `extra` is how much
    longer it may also be (a stream-copy video trim starts at the keyframe before)."""
    if output_length is None:
        return f"The {what} file could not be read, so the original was left untouched"
    expected = source_length - trim_start - trim_end
    if expected - _SHORT_TOLERANCE <= output_length <= expected + _LONG_TOLERANCE + extra:
        return None
    return (
        f"The {what} file came out {output_length:.0f} s long instead of about "
        f"{expected:.0f} s, so the original was left untouched"
    )


def fix_mismatch(
    src: str, out: str, duration: float, fixes: Mapping, job_id: int | None
) -> str | None:
    """A message when a video that Toolbox rewrote is not as long as its `fixes` make it, else
    None. `duration` is the source's own length, needed for a trim. Blocking (reads both)."""
    start, end = (float(fixes.get(key) or 0) for key in ("trim_start", "trim_end"))
    moved = (fixes.get("sync_offset_ms") or 0) / 1000
    if start <= 0 and end <= 0:
        # Moving the sound earlier shortens a video whose sound runs longest.
        return cut_short(src, out, video=True, less=max(0.0, -moved), job_id=job_id)
    # Stream copy keeps from the keyframe before; a delayed audio track, with no cut at the end,
    # makes the file longer by its delay.
    extra = (_KEYFRAME_TOLERANCE if start > 0 else 0.0) + (max(0.0, moved) if end <= 0 else 0.0)
    written = packet_length(out, video=True, job_id=job_id)
    return trim_mismatch(duration, written, start, end, extra=extra)
