"""A short MP3 of one audio track, made on the fly so it can be heard before it is changed."""

import json
import re
import subprocess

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


class SampleError(ValueError):
    """Why no sample could be made."""


def _run(cmd: list[str], timeout: float = _TIMEOUT) -> subprocess.CompletedProcess[bytes]:
    try:
        return subprocess.run(cmd, capture_output=True, timeout=timeout, check=True)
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


def _encode(
    path: str,
    ordinal: int,
    audio_filter: str,
    *,
    reading: list[str],
    writing: tuple[str, ...] = (),
    timeout: float = _TIMEOUT,
) -> tuple[bytes, bool]:
    """One ffmpeg run over the track, to MP3 on stdout, and whether what came out is silent."""
    cmd = ["ffmpeg", "-hide_banner", "-nostdin", "-nostats", *reading, "-i", path]
    cmd += ["-map", f"0:a:{ordinal}", "-af", audio_filter, *writing]
    # A pipe cannot be rewound to fill in a Xing header, so none is written.
    cmd += ["-c:a", "libmp3lame", "-b:a", "128k", "-write_xing", "0", "-f", "mp3", "pipe:1"]
    done = _run(cmd, timeout)
    peaks = _PEAK.findall(done.stderr.decode(errors="replace"))
    return done.stdout, not peaks or float(peaks[-1]) < _SILENT_BELOW_DB


def sample_track(path: str, ordinal: int) -> tuple[bytes, bool]:
    """Audio track `ordinal` of `path` as MP3 bytes, and whether the whole track is silent.

    A track silent where it would be sampled is sampled from its first sound instead. Blocking;
    nothing is written to disk."""
    duration, tracks = _probe(path)
    if not 0 <= ordinal < tracks:
        raise SampleError(f"There is no track {ordinal + 1} in this file")
    start, length = (duration * _FROM, _PART) if duration > _WHOLE else (0.0, _WHOLE)
    window = ["-ss", f"{start:.3f}", "-t", str(length)]
    sample, silent = _encode(path, ordinal, "volumedetect", reading=window)
    if not silent:
        return sample, False
    # A silent track gets removed for good, so one that fails to decode must not pass as one.
    return _encode(
        path,
        ordinal,
        _FROM_THE_SOUND,
        reading=["-max_error_rate", "0.01"],
        writing=("-t", str(_PART)),
        timeout=_SEARCH_TIMEOUT,
    )
