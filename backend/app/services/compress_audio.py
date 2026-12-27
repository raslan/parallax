"""What Compress does to a video's audio: each track copied or converted on its own, or, when
asked, all of them combined into one."""

import subprocess
from typing import NamedTuple

from app.services import media_length
from app.services.audio_combine import (
    MAX_ERRORS,
    Track,
    TrackChangeError,
    check_layout,
    codec_pairs,
    mix_input_args,
    mix_inputs,
    mix_sources,
    mixed_layout,
    parse_tracks,
    probe,
)
from app.services.audio_mix import (
    LOSSLESS_AUDIO,
    master_codec,
    master_codec_args,
    mix_filter,
    same_language,
    written_language,
)
from app.services.audio_repair import REPAIR_FILTER, REPAIR_INPUT
from app.services.common import kill_on_cancel
from app.services.stream_cache import WEB_SAFE_AUDIO_CODECS

AUDIO_MODES = ("auto", "copy", "reencode")
# AAC bitrate per quality for a stereo track; a surround track gets double (a 5.1 mix at 192k
# sounds worse than the stereo one at the same rate).
AUDIO_QUALITY_KBPS: dict[str, int] = {"low": 128, "medium": 192, "high": 256}

# mkvmerge writes size statistics onto each Matroska track. Metadata is carried over, so a stream
# that is re-encoded would keep its OLD bitrate, byte count and frame count (a 256k track now at
# 128k still says BPS=256000, and the scan trusts that tag). Cleared on re-encoded streams only; a
# copied stream's statistics are still true.
_STALE_STATS_TAGS = (
    "BPS",
    "DURATION",
    "NUMBER_OF_FRAMES",
    "NUMBER_OF_BYTES",
    "_STATISTICS_TAGS",
    "_STATISTICS_WRITING_APP",
    "_STATISTICS_WRITING_DATE_UTC",
)


def clear_stale_stats(kind: str, ordinal: int) -> list[str]:
    return [a for tag in _STALE_STATS_TAGS for a in (f"-metadata:s:{kind}:{ordinal}", f"{tag}=")]


class AudioOptions(NamedTuple):
    """What the user picked for audio on the Compress page.

    `auto` copies every track the browser can play and re-encodes the rest to AAC, `copy` never
    touches audio, `reencode` converts every track to AAC (a track already at or under the target
    is copied, so audio is never up-converted). `stereo` also folds surround tracks to two channels.
    `combine` mixes a file's tracks into one, always encoded, when they share a language. `repair`
    converts every track whatever the mode, with silence where the source cannot be decoded.
    """

    mode: str = "auto"
    quality: str = "medium"
    stereo: bool = False
    combine: bool = False
    repair: bool = False


def audio_target_kbps(quality: str, channels: int | None) -> int:
    base = AUDIO_QUALITY_KBPS.get(quality, AUDIO_QUALITY_KBPS["medium"])
    return base * 2 if channels and channels > 2 else base


def measure_unknown_bitrates(path: str, streams: list[dict] | None, job_id: int) -> None:
    """Gives each audio stream of `path` with no stated bitrate (common in Matroska) the one its
    packets add up to, so a repair never raises it. Blocking (reads the whole file)."""
    unknown = {
        s["index"]: s for s in streams or [] if s["codec_type"] == "audio" and not s.get("bit_rate")
    }
    if not unknown:
        return
    cmd = ["ffprobe", "-v", "error", "-select_streams", "a", "-of", "csv=p=0"]
    cmd += ["-show_entries", "packet=stream_index,pts_time,size", path]
    sizes = dict.fromkeys(unknown, 0)
    times: dict[int, tuple[float, float]] = {}
    with subprocess.Popen(
        cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True
    ) as proc:
        with kill_on_cancel(proc, job_id):
            for line in proc.stdout or ():
                fields = line.strip().split(",")
                if len(fields) < 3 or fields[1] == "N/A" or int(fields[0]) not in unknown:
                    continue
                index, at = int(fields[0]), float(fields[1])
                sizes[index] += int(fields[2])
                times[index] = (times[index][0] if index in times else at, at)
    for index, (first, last) in times.items():
        if last - first > 1:
            unknown[index]["bit_rate"] = int(sizes[index] * 8 / (last - first))


def audio_choice(s: dict, opts: AudioOptions, force: bool) -> tuple[int | None, int | None]:
    """What to do with one audio stream: `(kbps, channels)` to encode as AAC, or `(None, None)`
    to copy it. `force` means the container is changing and every track is converted."""
    force = force or opts.repair
    mode = "reencode" if force else opts.mode
    codec = (s.get("codec_name") or "").lower()
    if mode == "copy":
        return None, None
    if mode == "auto" and codec in WEB_SAFE_AUDIO_CODECS:
        return None, None
    src_ch = s.get("channels")
    out_ch = 2 if opts.stereo and src_ch and src_ch > 2 else src_ch
    target = audio_target_kbps(opts.quality, out_ch)
    # Round half up, as the frontend's Math.round does (Python's round() goes to even).
    src_kbps = int(s["bit_rate"] / 1000 + 0.5) if s.get("bit_rate") else None
    if mode == "reencode" and not force:
        # Already AAC at or under the target (a re-encode could only lower its quality).
        if codec == "aac" and src_kbps and src_kbps <= target * 1.15 and out_ch == src_ch:
            return None, None
    # A lossless source has no bitrate worth matching.
    if src_kbps and codec not in LOSSLESS_AUDIO:
        target = min(target, src_kbps)
    return target, (out_ch if out_ch != src_ch else None)


def unread_tracks_kbps(opts: AudioOptions, force: bool) -> int | None:
    """The AAC rate for every track of a file whose streams could not be read, None to copy them:
    without the tracks nothing can be judged, so only an explicit re-encode, a repair or a changed
    container (`force`) converts."""
    convert = force or opts.repair or opts.mode == "reencode"
    return audio_target_kbps(opts.quality, None) if convert else None


def track_args(ordinal: int, kbps: int, channels: int | None, *, repair: bool) -> list[str]:
    """The options that encode output audio stream `ordinal` as `audio_choice` decided."""
    args = [f"-c:a:{ordinal}", "aac", f"-b:a:{ordinal}", f"{kbps}k"]
    if channels:
        args += [f"-ac:a:{ordinal}", str(channels)]
    if repair:
        args += [f"-filter:a:{ordinal}", REPAIR_FILTER]
    return args + clear_stale_stats("a", ordinal)


class Combined(NamedTuple):
    """How one file's audio tracks become a single one, output audio stream 0 mapped as `[mix]`."""

    mixed: list[Track]
    ext: str
    layout: str  # what the written track must report
    language: str
    input_args: tuple[str, ...]  # global options and inputs, to follow the command's first `-i`
    filter_complex: str
    stream_args: list[str]
    info: str


def plan_combine(
    path: str, out_ext: str, audio: AudioOptions, force: bool
) -> tuple[Combined | None, str | None, str | None]:
    """`(combined, skipped, refused)`: the combined track `path` gets; or why it keeps its tracks,
    for the job log; or why it must not be touched at all. `force` means the container changes."""
    try:
        return (*_plan(path, out_ext, audio, force), None)
    except TrackChangeError as exc:
        return None, None, str(exc)


def _plan(
    path: str, out_ext: str, audio: AudioOptions, force: bool
) -> tuple[Combined | None, str | None]:
    tracks = parse_tracks(probe(path)[0])
    if len(tracks) < 2:
        return None, None
    if not same_language([t.language for t in tracks]):
        return None, "not combined: tracks differ in language"
    mixed = mix_sources(path, tracks)

    # Copy hides the quality and surround choices, so neither applies to it.
    chosen = force or audio.repair or audio.mode != "copy"
    stereo = chosen and audio.stereo and max(t.channels for t in mixed) > 2
    sources = [(c, min(channels, 2) if stereo else channels) for c, channels in codec_pairs(mixed)]
    widest = max(channels for _, channels in sources)
    kbps = audio_target_kbps(audio.quality, widest) if chosen else None
    codec = master_codec(sources, out_ext)
    encoder_args = master_codec_args(sources, out_ext, "0", kbps)

    language = mixed[0].language
    default = "+default" if any(t.default for t in mixed) else "-default"
    stream_args = ["-disposition:a:0", default, *encoder_args]
    stream_args += ["-metadata:s:a:0", f"language={written_language(language, out_ext)}"]
    rate = f" {encoder_args[-1]}" if "-b:a:0" in encoder_args else ""
    info = f"{len(mixed)} audio tracks combined into one {codec.upper()}{rate} track"
    # A damaged end counts as part of the mix, or `verify_combined` would call it short.
    ordinals = [t.ordinal for t in mixed]
    repair_to = media_length.packet_length(path, audio=ordinals) if audio.repair else None
    if audio.repair and repair_to is None:
        raise TrackChangeError("The file could not be read, so nothing was changed")
    combined = Combined(
        mixed=mixed,
        ext=out_ext,
        layout="stereo" if stereo else mixed_layout(mixed, out_ext),
        language=language,
        input_args=(
            *([] if audio.repair else MAX_ERRORS),
            *mix_input_args(path, mixed, REPAIR_INPUT if audio.repair else ()),
        ),
        filter_complex=mix_filter(
            mix_inputs(mixed), "mix", codec, stereo=stereo, repair_to=repair_to
        ),
        stream_args=stream_args,
        info=info + (" in stereo" if stereo else ""),
    )
    return combined, None


def verify_combined(src: str, out: str, combined: Combined, *, job_id: int) -> str | None:
    """Why `out` does not hold the combined track of `src` as planned, else None. Blocking."""
    try:
        tracks = parse_tracks(probe(out)[0])
        if [t.language for t in tracks] != [combined.language]:
            return "The new file lacks the combined track, so the original was left untouched"
        check_layout(tracks[0], combined.layout, combined.ext)
    except TrackChangeError as exc:
        return str(exc)
    # The picture outlasting the sound would hide a short mix from the whole-file length check.
    sources = [t.ordinal for t in combined.mixed]
    return media_length.mix_short(src, sources, out, 0, job_id=job_id)
