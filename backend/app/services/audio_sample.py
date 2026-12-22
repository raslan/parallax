"""A short MP3 of one audio track, made on the fly so it can be heard before it is changed."""

import contextlib
import json
import re
import subprocess
import threading
import time
from collections.abc import Callable, Iterator

_WHOLE, _PART, _FROM = 60, 20, 0.3
_SILENT_BELOW_DB = -60.0
_TIMEOUT = 60
# Looking for sound reads the whole file, which on a large one over a network takes minutes.
_SEARCH_TIMEOUT = 600
# Drops everything before the first sound; a track with none comes out empty.
_FROM_THE_SOUND = (
    f"silenceremove=start_periods=1:start_threshold={_SILENT_BELOW_DB}dB:detection=peak,"
    "asetpts=N/SR/TB,volumedetect"
)
_PEAK = re.compile(r"Parsed_volumedetect.* max_volume: (\S+) dB")
# Folded to what a browser plays; by default the downmix drops the LFE, leaving such a track mute.
# Float, or the downmix is turned down as a whole to leave headroom.
_HEARD = "aresample=lfe_mix_level=1,aformat=sample_fmts=fltp:channel_layouts=mono|stereo"
_SLOTS = threading.BoundedSemaphore(2)
# A waiting request holds a server thread, so it gives up after this long.
_WAIT = 60
_POLL = 0.25


class SampleError(ValueError):
    """Why no sample could be made."""


class SampleBusy(SampleError):
    """Every slot stayed taken for as long as a request waits."""


class SampleCancelled(SampleError):
    """Whoever asked has stopped waiting."""


Gone = Callable[[], bool]
"""Says whether whoever asked for the sample has stopped waiting for it."""


@contextlib.contextmanager
def slot(slots: threading.Semaphore, gone: Gone) -> Iterator[None]:
    """A turn among `slots`, waited for while someone still wants it."""
    give_up = time.monotonic() + _WAIT
    while not slots.acquire(timeout=_POLL):
        if gone():
            raise SampleCancelled("Sampling was cancelled")
        if time.monotonic() >= give_up:
            raise SampleBusy("Other tracks are still being sampled. Try again in a moment")
    try:
        yield
    finally:
        slots.release()


def run(cmd: list[str], gone: Gone, timeout: float) -> tuple[bytes, bytes]:
    """stdout and stderr of `cmd`, which is killed past `timeout` or once `gone`."""
    deadline = time.monotonic() + timeout
    try:
        with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as proc:
            try:
                while True:
                    try:
                        out, errors = proc.communicate(timeout=_POLL)
                        break
                    except subprocess.TimeoutExpired:
                        if gone():
                            raise SampleCancelled("Sampling was cancelled") from None
                        if time.monotonic() >= deadline:
                            raise SampleError("Sampling this track took too long") from None
            finally:
                if proc.poll() is None:
                    proc.kill()
    except OSError as exc:
        raise SampleError("This track could not be read") from exc
    if proc.returncode != 0:
        raise SampleError("This track could not be read")
    return out, errors


def probe(path: str, gone: Gone) -> tuple[float, int]:
    """The file's length in seconds (0 when unknown) and how many audio tracks it has."""
    cmd = ["ffprobe", "-v", "error", "-select_streams", "a"]
    cmd += ["-show_entries", "stream=index:format=duration", "-of", "json", path]
    data = json.loads(run(cmd, gone, _TIMEOUT)[0])
    try:
        duration = float(data["format"]["duration"])
    except (KeyError, ValueError):
        duration = 0.0
    return duration, len(data.get("streams", []))


def _encode(
    path: str,
    ordinal: int,
    audio_filter: str,
    *,
    gone: Gone,
    timeout: float,
    reading: list[str],
    writing: tuple[str, ...] = (),
) -> tuple[bytes, bool]:
    """One ffmpeg run over the track, to MP3 on stdout, and whether what came out is silent."""
    cmd = ["ffmpeg", "-hide_banner", "-nostdin", "-nostats", *reading, "-i", path]
    cmd += ["-map", f"0:a:{ordinal}", "-af", f"{audio_filter},{_HEARD}", *writing]
    # A pipe cannot be rewound to fill in a Xing header, so none is written.
    cmd += ["-c:a", "libmp3lame", "-b:a", "128k", "-write_xing", "0", "-f", "mp3", "pipe:1"]
    out, errors = run(cmd, gone, timeout)
    peaks = _PEAK.findall(errors.decode(errors="replace"))
    return out, not peaks or float(peaks[-1]) < _SILENT_BELOW_DB


def sample_track(path: str, ordinal: int, gone: Gone = lambda: False) -> tuple[bytes, bool]:
    """Audio track `ordinal` of `path` as MP3 bytes, and whether the whole track is silent.

    A track silent where it would be sampled is sampled from its first sound instead. Blocking,
    until done or `gone`; nothing is written to disk."""
    with slot(_SLOTS, gone):
        duration, tracks = probe(path, gone)
        if not 0 <= ordinal < tracks:
            raise SampleError(f"There is no track {ordinal + 1} in this file")
        start, length = (duration * _FROM, _PART) if duration > _WHOLE else (0.0, _WHOLE)
        window = ["-ss", f"{start:.3f}", "-t", str(length)]
        sample, silent = _encode(
            path, ordinal, "volumedetect", gone=gone, timeout=_TIMEOUT, reading=window
        )
        if not silent:
            return sample, False
        # A silent track gets removed for good, so one that fails to decode must not pass as one.
        return _encode(
            path,
            ordinal,
            _FROM_THE_SOUND,
            gone=gone,
            timeout=_SEARCH_TIMEOUT,
            reading=["-max_error_rate", "0.01"],
            writing=("-t", str(_PART)),
        )
