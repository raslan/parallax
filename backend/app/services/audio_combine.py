"""Reading a video's audio tracks and mixing several into one safely, for Audio Controls
(`audio_tracks`) and Compress (`compress_audio`). The filter and encoder rules are `audio_mix`."""

import json
import subprocess
from collections.abc import Sequence
from dataclasses import dataclass

from app.services.audio_mix import (
    MixInput,
    channel_layout,
    codec_id,
    master_codec,
    mix_layout,
    normalize_language,
    track_title,
)
from app.services.scanner import _int_or_none, is_cover_art

# Or a layer that half fails to decode goes missing from the mix unnoticed.
MAX_ERRORS = ["-max_error_rate", "0.01"]
# ffmpeg's exit status when more packets than `-max_error_rate` allows could not be decoded.
DECODE_ERRORS = 69
# aresample builds the silence before a late track as one buffer: about 200 MB a minute in 7.1.
_LATEST_START = 60
# ffmpeg takes each input's start time for these from the streams that input reads, so a track
# with an `-i` of its own loses its offset from the picture (its AVFMT_TS_DISCONT demuxers).
OWN_START_FORMATS = frozenset(
    {"dhav", "hls", "live_flv", "m4v", "mpeg", "mpegts", "mpegtsraw", "ogg", "rcwt", "ty"}
)


class TrackChangeError(ValueError):
    """Why a file's audio tracks were not changed. The file is as it was."""


@dataclass(frozen=True)
class Track:
    ordinal: int
    index: int
    codec: str
    channels: int
    sample_rate: int | None
    language: str
    title: str | None
    default: bool
    layout: str | None = None


def _lower_keys(tags: dict | None) -> dict:
    return {str(k).lower(): v for k, v in (tags or {}).items()}


def _ffprobe(path: str, args: list[str], timeout: float = 30) -> dict:
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", *args, "-of", "json", path],
            capture_output=True,
            text=True,
            errors="replace",
            timeout=timeout,
            check=True,
        ).stdout
        return json.loads(out)
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        raise TrackChangeError("The file could not be read") from exc


def probe(path: str) -> tuple[list[dict], dict]:
    """Every stream of `path` and the file's own tags, with the tag names lower-cased."""
    entries = (
        "stream=index,codec_type,codec_name,profile,channels,channel_layout,sample_rate"
        ":stream_tags:stream_disposition=default,attached_pic:format_tags"
    )
    data = _ffprobe(path, ["-show_entries", entries])
    streams = [{**s, "tags": _lower_keys(s.get("tags"))} for s in data.get("streams", [])]
    return streams, _lower_keys(data.get("format", {}).get("tags"))


def parse_tracks(streams: list[dict]) -> list[Track]:
    """The audio tracks among `probe`'s streams, in file order."""
    audio = [s for s in streams if s.get("codec_type") == "audio"]
    return [
        Track(
            ordinal=ordinal,
            index=s["index"],
            codec=codec_id(s.get("codec_name") or "", s.get("profile")),
            channels=_int_or_none(s.get("channels")) or 0,
            sample_rate=_int_or_none(s.get("sample_rate")),
            language=normalize_language(s["tags"].get("language")),
            title=track_title(s["tags"]),
            default=bool((s.get("disposition") or {}).get("default")),
            layout=s.get("channel_layout"),
        )
        for ordinal, s in enumerate(audio)
    ]


def _start(path: str, ordinal: int) -> float:
    """Seconds from the start of the file to the first packet of audio track `ordinal`. The
    stream header does not say: Matroska's reads 0 for a track that starts late."""
    args = ["-select_streams", f"a:{ordinal}", "-read_intervals", "%+#1"]
    args += ["-show_entries", "packet=pts_time:format=start_time"]
    # Reaching a late track's first packet reads everything before it.
    data = _ffprobe(path, args, timeout=600)
    try:
        first = float(data["packets"][0]["pts_time"])
        return first - float(data.get("format", {}).get("start_time") or 0)
    except (IndexError, KeyError, ValueError):
        return 0.0


def mix_inputs(mixed: list[Track]) -> list[MixInput]:
    """`mixed` as inputs 1 onwards of the command, each with an `-i` of its own."""
    return [MixInput(f"{n}:a:{t.ordinal}", t.channels, t.layout) for n, t in enumerate(mixed, 1)]


def codec_pairs(mixed: list[Track]) -> list[tuple[str, int]]:
    return [(t.codec, t.channels) for t in mixed]


def mix_sources(path: str, mixed: list[Track]) -> list[Track]:
    """The tracks to mix, in the order they are fed to the mix. Raises for a kind of file that
    cannot keep them in sync, a track starting too late, or speakers no layout holds together."""
    if mixed:
        found = _ffprobe(path, ["-show_entries", "format=format_name"])
        if (name := found.get("format", {}).get("format_name")) in OWN_START_FORMATS:
            raise TrackChangeError(
                f"Combined audio in this kind of file ({name}) would lose its sync with the "
                "picture, so nothing was changed"
            )
    for track in mixed:
        if (start := _start(path, track.ordinal)) > _LATEST_START:
            minutes = round(start / 60)
            raise TrackChangeError(
                f"Audio track {track.ordinal + 1} starts {minutes} "
                f"minute{'' if minutes == 1 else 's'} into the file, too late to combine, "
                "so nothing was changed"
            )
    # The mix takes the first input's sample rate, so the highest one goes first.
    ordered = sorted(mixed, key=lambda t: -(t.sample_rate or 0))
    if ordered:
        try:
            mix_layout(mix_inputs(ordered))
        except ValueError as exc:
            raise TrackChangeError(f"{exc}, so nothing was changed") from exc
    return ordered


def mix_input_args(path: str, mixed: list[Track], options: Sequence[str] = ()) -> list[str]:
    """One `-i path` for each track to mix, to follow the command's first input, each with the
    input `options`."""
    args: list[str] = []
    for track in mixed:
        args += options
        # Or the AC-3 family's dynamic range compression is baked into the new track.
        if track.codec in ("ac3", "eac3"):
            args += ["-drc_scale", "0"]
        args += ["-i", path]
    return args


def insert_after_video(specs: list[str], streams: list[dict], new: list[str]) -> None:
    """Put the audio specifiers `new` into the map list right after the picture: attachments must
    stay after the subtitles."""
    videos = {
        f"0:{s['index']}"
        for s in streams
        if s.get("codec_type") == "video" and not (s.get("cover") or is_cover_art(s))
    }
    at = max((i + 1 for i, spec in enumerate(specs) if spec in videos), default=0)
    specs[at:at] = new


def mixed_layout(mixed: list[Track], ext: str) -> str:
    """The layout the combined track of an `ext` file should come out with."""
    return mix_layout(mix_inputs(mixed), master_codec(codec_pairs(mixed), ext))


def check_layout(master: Track, layout: str, ext: str) -> None:
    """Refuse a combined track the encoder could not give its layout: AAC stores some with none,
    and a player then puts sound in the wrong speakers."""
    if channel_layout(master.layout, master.channels) != layout:
        raise TrackChangeError(
            f"The combined track cannot keep the {layout} layout in this {ext} file, "
            "so nothing was changed"
        )
