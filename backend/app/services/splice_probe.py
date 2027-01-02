"""What a merge needs to know about each source file, read with ffprobe."""

import functools
import json
import os
import subprocess
from dataclasses import dataclass

from app.services.audio_mix import normalize_language, track_title
from app.services.splice_subtitles import SubtitleStream, parse_subtitles


@dataclass(frozen=True)
class StreamFacts:
    path: str
    duration: float
    vcodec: str | None
    width: int | None
    height: int | None
    fps: float | None
    pix_fmt: str | None
    acodec: str | None
    sample_rate: int | None
    channels: int | None
    rotation: int = 0  # display rotation in degrees, legacy `rotate` tag convention (0/90/180/270)
    audio_ordinal: int | None = None  # the track merged; the audio facts above are its own
    audio_tracks: tuple[dict, ...] = ()
    layout: tuple[str, ...] = ()  # the kind of each stream, in file order
    av_duration: float | None = None  # the picture or the picked track, whichever ends later
    subtitles: tuple[SubtitleStream, ...] = ()

    @property
    def has_audio(self) -> bool:
        return self.acodec is not None


def _fraction(value: str | None) -> float | None:
    if not value:
        return None
    try:
        if "/" in value:
            num, den = value.split("/", 1)
            return float(num) / float(den) if float(den) else None
        return float(value)
    except ValueError:
        return None


def _int(value) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _rotation(video: dict) -> int:
    """Display rotation of a video stream, normalised to the legacy `rotate` tag
    convention. ffprobe reports a Display Matrix rotation with the opposite sign."""
    for side in video.get("side_data_list") or []:
        if "rotation" in side:
            try:
                return round(-float(side["rotation"])) % 360
            except (TypeError, ValueError):
                return 0
    try:
        return round(float((video.get("tags") or {}).get("rotate", 0))) % 360
    except (TypeError, ValueError):
        return 0


class ProbeError(RuntimeError):
    """A source file could not be probed (missing, unreadable, not a video)."""


def _listed_track(ordinal: int, stream: dict) -> dict:
    tags = stream.get("tags") or {}
    return {
        "ordinal": ordinal,
        "language": normalize_language(tags.get("language")) or None,
        "title": track_title(tags),
        "default": bool((stream.get("disposition") or {}).get("default")),
        "codec": stream.get("codec_name"),
        "channels": _int(stream.get("channels")),
    }


def _picked_ordinal(path: str, audios: list[dict], ordinal: int | None) -> int | None:
    """`ordinal`, else the default-flagged track, else the first. None for a file without audio."""
    if not audios:
        return None
    if ordinal is None:
        return next((i for i, s in enumerate(audios) if s.get("disposition", {}).get("default")), 0)
    if not 0 <= ordinal < len(audios):
        raise ProbeError(f"{os.path.basename(path)} has no audio track {ordinal + 1}")
    return ordinal


def _stream_seconds(stream: dict) -> float | None:
    """A stream's own length: MP4 states it, Matroska writes a `DURATION` tag."""
    stated = stream.get("duration") or (stream.get("tags") or {}).get("DURATION")
    if not stated:
        return None
    try:
        seconds = 0.0
        for part in str(stated).split(":"):
            seconds = seconds * 60 + float(part)
        return seconds
    except ValueError:
        return None


def parse_probe(path: str, data: dict, audio_ordinal: int | None = None) -> StreamFacts:
    streams = data.get("streams") or []
    video = next((s for s in streams if s.get("codec_type") == "video"), {})
    audios = [s for s in streams if s.get("codec_type") == "audio"]
    picked = _picked_ordinal(path, audios, audio_ordinal)
    audio = {} if picked is None else audios[picked]
    try:
        duration = float((data.get("format") or {}).get("duration") or 0)
    except ValueError:
        duration = 0.0
    merged = [s for s in (video, audio) if s]
    lengths = [t for s in merged if (t := _stream_seconds(s)) is not None]
    return StreamFacts(
        path=path,
        duration=duration,
        vcodec=video.get("codec_name"),
        width=_int(video.get("width")),
        height=_int(video.get("height")),
        fps=_fraction(video.get("r_frame_rate")),
        pix_fmt=video.get("pix_fmt"),
        acodec=audio.get("codec_name"),
        sample_rate=_int(audio.get("sample_rate")),
        channels=_int(audio.get("channels")),
        rotation=_rotation(video),
        audio_ordinal=picked,
        audio_tracks=tuple(_listed_track(i, s) for i, s in enumerate(audios)),
        layout=tuple(str(s.get("codec_type")) for s in streams),
        subtitles=parse_subtitles(streams),
        av_duration=max(lengths) if lengths and len(lengths) == len(merged) else None,
    )


def probe_facts(path: str, audio_ordinal: int | None = None) -> StreamFacts:
    """Remembered until the file changes: every new order of a long merge asks for all of them."""
    try:
        st = os.stat(path)
    except OSError:
        return _probe(path, audio_ordinal)
    # ctime too: a track edit can keep the size, and the old mtime is copied onto it.
    return _probe_known(path, audio_ordinal, (st.st_size, st.st_mtime_ns, st.st_ctime_ns))


@functools.lru_cache(maxsize=4096)
def _probe_known(path: str, audio_ordinal: int | None, _version: tuple[int, ...]) -> StreamFacts:
    return _probe(path, audio_ordinal)


def _probe(path: str, audio_ordinal: int | None) -> StreamFacts:
    name = os.path.basename(path)
    try:
        result = subprocess.run(
            [
                "ffprobe",
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_streams",
                "-show_format",
                path,
            ],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
    except subprocess.TimeoutExpired as e:
        raise ProbeError(f"Probing {name} timed out") from e
    except OSError as e:
        raise ProbeError(f"Could not run ffprobe on {name}: {e}") from e
    try:
        facts = parse_probe(path, json.loads(result.stdout or "{}"), audio_ordinal)
    except ValueError as e:
        raise ProbeError(f"Could not read {name}") from e
    if result.returncode != 0:
        raise ProbeError(f"Could not read {name}")
    if facts.vcodec is None:
        raise ProbeError(f"{name} has no video stream")
    return facts
