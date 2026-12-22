"""A short MP3 of one audio track, made on the fly so it can be heard before it is changed."""

import json
import re
import subprocess

_WHOLE, _PART, _FROM = 60, 20, 0.3
_SILENT_BELOW_DB = -60.0
_TIMEOUT = 60
_PEAK = re.compile(r"Parsed_volumedetect.* max_volume: (\S+) dB")


class SampleError(ValueError):
    """Why no sample could be made."""


def _run(cmd: list[str]) -> subprocess.CompletedProcess[bytes]:
    try:
        return subprocess.run(cmd, capture_output=True, timeout=_TIMEOUT, check=True)
    except subprocess.TimeoutExpired as exc:
        raise SampleError("Sampling this track took too long") from exc
    except (OSError, subprocess.CalledProcessError) as exc:
        raise SampleError("This track could not be read") from exc


def _probe(path: str) -> tuple[float, int]:
    """The file's length in seconds (0 when unknown) and how many audio tracks it has."""
    cmd = ["ffprobe", "-v", "error", "-select_streams", "a"]
    cmd += ["-show_entries", "stream=index:format=duration", "-of", "json", path]
    data = json.loads(_run(cmd).stdout)
    try:
        duration = float(data["format"]["duration"])
    except (KeyError, ValueError):
        duration = 0.0
    return duration, len(data.get("streams", []))


def sample_track(path: str, ordinal: int) -> tuple[bytes, bool]:
    """Audio track `ordinal` of `path` as MP3 bytes, and whether the sample is silent (also when
    the track has nothing there at all). Blocking; nothing is written to disk."""
    duration, tracks = _probe(path)
    if not 0 <= ordinal < tracks:
        raise SampleError(f"There is no track {ordinal + 1} in this file")
    start, length = (duration * _FROM, _PART) if duration > _WHOLE else (0.0, _WHOLE)
    cmd = ["ffmpeg", "-hide_banner", "-nostdin", "-nostats"]
    cmd += ["-ss", f"{start:.3f}", "-t", str(length), "-i", path, "-map", f"0:a:{ordinal}"]
    cmd += ["-af", "volumedetect", "-c:a", "libmp3lame", "-b:a", "128k"]
    # A pipe cannot be rewound to fill in a Xing header, so none is written.
    cmd += ["-write_xing", "0", "-f", "mp3", "pipe:1"]
    done = _run(cmd)
    peaks = _PEAK.findall(done.stderr.decode(errors="replace"))
    return done.stdout, not peaks or float(peaks[-1]) < _SILENT_BELOW_DB
