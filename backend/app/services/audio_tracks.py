"""Change the audio tracks of a video file in place: default, removal, language tags and combining
several tracks into one."""

import contextlib
import json
import os
import re
import shutil
import subprocess
import tempfile
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field, replace
from typing import Literal

from app.services import file_props, media_length, mp4_boxes
from app.services.audio_mix import (
    MixInput,
    channel_layout,
    codec_id,
    master_codec,
    master_codec_args,
    mix_filter,
    mix_layout,
    normalize_language,
    normalize_title,
    track_title,
)
from app.services.common import (
    kill_on_cancel,
    replace_source,
    should_cancel,
    temp_sibling_path,
    unwritable_folder,
)
from app.services.compressor import (
    _ATTACHMENT_EXTS,
    _MP4_FAMILY,
    StreamPlan,
    _plan_streams,
    _probe_streams,
    extract_covers,
)
from app.services.scanner import _int_or_none

SUPPORTED_EXTS = frozenset({".mkv", ".mp4", ".m4v", ".mov", ".webm"})

# File-level tags a muxer writes from itself, so one missing from the new file is no loss.
_MUXER_TAGS = frozenset(
    {"major_brand", "minor_version", "compatible_brands", "encoder", "encoding_tool", "duration"}
)
# `Track.ordinal` of the combined track in a result.
_MASTER = -1
# ffmpeg's exit status when more packets than `-max_error_rate` allows could not be decoded.
_DECODE_ERRORS = 69
# aresample builds the silence before a late track as one buffer: about 200 MB a minute in 7.1.
_LATEST_START = 60


class TrackChangeError(ValueError):
    """Why a file's audio tracks were not changed. The file is as it was."""


class TracksChanged(TrackChangeError):
    """The file no longer holds the tracks the change was made for."""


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


@dataclass(frozen=True)
class TrackChange:
    expect: tuple[tuple[str | None, str | None], ...]  # (language, title) per track, file order
    remove: frozenset[int] = frozenset()
    combine: tuple[int, ...] = ()
    default: int | Literal["master"] | None = None
    languages: Mapping[int, str] = field(default_factory=dict)  # ordinal -> ISO 639-2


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


def _probe(path: str) -> tuple[list[dict], dict]:
    """Every stream of `path` and the file's own tags, with the tag names lower-cased."""
    entries = (
        "stream=index,codec_type,codec_name,profile,channels,channel_layout,sample_rate"
        ":stream_tags:stream_disposition=default:format_tags"
    )
    data = _ffprobe(path, ["-show_entries", entries])
    streams = [{**s, "tags": _lower_keys(s.get("tags"))} for s in data.get("streams", [])]
    return streams, _lower_keys(data.get("format", {}).get("tags"))


def _audio_tracks(streams: list[dict]) -> list[Track]:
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


def probe_tracks(path: str) -> list[Track]:
    return _audio_tracks(_probe(path)[0])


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


def _sources(path: str, tracks: list[Track], change: TrackChange) -> list[Track]:
    """The tracks to mix, in the order they are fed to the mix. Raises for one starting too late,
    or for speakers that no layout holds together."""
    mixed = [t for t in tracks if t.ordinal in change.combine]
    for track in mixed:
        if (start := _start(path, track.ordinal)) > _LATEST_START:
            minutes = round(start / 60)
            raise TrackChangeError(
                f"Audio track {track.ordinal + 1} starts {minutes} "
                f"minute{'' if minutes == 1 else 's'} into the file, too late to combine, "
                "so nothing was changed"
            )
    # The mix takes the first input's sample rate, so the highest one goes first.
    mixed.sort(key=lambda t: -(t.sample_rate or 0))
    if mixed:
        try:
            mix_layout(_mix_inputs(mixed))
        except ValueError as exc:
            raise TrackChangeError(f"{exc}, so nothing was changed") from exc
    return mixed


def _mix_inputs(mixed: list[Track]) -> list[MixInput]:
    """`mixed` as inputs 1 onwards of the command, each with an `-i` of its own."""
    return [MixInput(f"{n}:a:{t.ordinal}", t.channels, t.layout) for n, t in enumerate(mixed, 1)]


def _codec_pairs(mixed: list[Track]) -> list[tuple[str, int]]:
    return [(t.codec, t.channels) for t in mixed]


def _master(mixed: list[Track]) -> Track:
    """The combined track of `mixed`, already carrying their new languages."""
    languages = {t.language for t in mixed}
    return Track(
        ordinal=_MASTER,
        index=_MASTER,
        codec="",
        channels=max(t.channels for t in mixed),
        sample_rate=None,
        language=languages.pop() if len(languages) == 1 else "mul",
        title=None,
        default=any(t.default for t in mixed),
    )


def _result(tracks: list[Track], change: TrackChange) -> list[Track]:
    """The audio tracks as the file will hold them after `change`, in output order."""
    tagged = [
        replace(t, language=normalize_language(change.languages.get(t.ordinal, t.language)))
        for t in tracks
    ]
    mixed = [t for t in tagged if t.ordinal in change.combine]
    kept = [t for t in tagged if t.ordinal not in change.remove and t not in mixed]
    if mixed:
        at = sum(t.ordinal < mixed[0].ordinal for t in kept)
        kept.insert(at, _master(mixed))
    if change.default is not None:
        first = _MASTER if change.default == "master" else change.default
        kept.sort(key=lambda t: t.ordinal != first)
        return [replace(t, default=t.ordinal == first) for t in kept]
    # Nothing to change, so a second default flag alone is not a change either.
    if kept == tracks:
        return kept
    if any(t.default for t in tracks) and not any(t.default for t in kept):
        kept[0] = replace(kept[0], default=True)
    # A changed file gets one default at most: the first flagged track.
    top = next((n for n, t in enumerate(kept) if t.default), None)
    return [replace(t, default=n == top) for n, t in enumerate(kept)]


def _check_combine(change: TrackChange) -> None:
    mixed = set(change.combine)
    if change.combine and (len(mixed) < 2 or len(mixed) != len(change.combine)):
        raise TrackChangeError("Combining needs two or more different tracks")
    if mixed & change.remove:
        raise TrackChangeError("A track cannot be both removed and combined")
    if change.default == "master" and not mixed:
        raise TrackChangeError("There is no combined track to make the default")
    if change.default in mixed:
        raise TrackChangeError("Make the combined track the default, not a track mixed into it")


def validate_change(tracks: list[Track], change: TrackChange) -> None:
    """Raise TrackChangeError unless `change` can be made to a file holding `tracks`."""
    expected = [(normalize_language(lang), normalize_title(title)) for lang, title in change.expect]
    if expected != [(t.language, normalize_title(t.title)) for t in tracks]:
        raise TracksChanged("The file's audio tracks changed, so nothing was changed")
    _check_combine(change)
    named = {*change.remove, *change.combine, *change.languages}
    if isinstance(change.default, int):
        named.add(change.default)
    if unknown := sorted(named - set(range(len(tracks)))):
        raise TrackChangeError(f"There is no track {unknown[0] + 1} in this file")
    if len(change.remove) >= len(tracks):
        raise TrackChangeError("A file needs at least one audio track")
    if change.default in change.remove:
        raise TrackChangeError("The default track cannot be one that is removed")
    for code in change.languages.values():
        if not re.fullmatch("[a-z]{3}", code):
            raise TrackChangeError(f"'{code}' is not a three-letter language code")
    if _result(tracks, change) == tracks:
        raise TrackChangeError("There is nothing to change in this file")


def _would_lose(s: dict, ext: str, mapped: set[int], timecode: bool) -> bool:
    """Whether the new file would not hold the source's stream `s` as it is."""
    if s["codec_type"] == "video" and s["cover"] and ext in _ATTACHMENT_EXTS:
        # An unreadable one would be mapped, which writes it as a one-frame video track.
        return "cover_file" not in s
    if s["codec_type"] == "subtitle" and ext in _MP4_FAMILY and s["codec_name"] != "mov_text":
        return True
    if s["index"] in mapped:
        return False
    # The MP4 muxers write these themselves, from the chapters and the picture's `timecode`.
    if ext in _MP4_FAMILY and s.get("chapter_track"):
        return False
    return not (timecode and s.get("tag") == "tmcd" and ext in (".mp4", ".m4v"))


def _plan(path: str, ext: str, cover_dir: str) -> StreamPlan:
    """Compress's plan for everything that is not audio, refused if it would lose a stream."""
    streams = _probe_streams(path)
    if streams is None:
        raise TrackChangeError("The file could not be read")
    others = [s for s in streams if s["codec_type"] != "audio"]
    if ext in _ATTACHMENT_EXTS:
        extract_covers(path, others, cover_dir)
    plan = _plan_streams(ext, others)
    mapped = {int(spec.split(":")[1]) for spec in plan.map_args[1::2]}
    timecode = any(s["codec_type"] == "video" and "timecode" in s["tags"] for s in others)
    for s in others:
        if _would_lose(s, ext, mapped, timecode):
            kind = "cover picture" if s["cover"] else s["codec_type"]
            what = s["tag"] if kind == "data" else s["codec_name"]
            raise TrackChangeError(
                f"The {kind} stream {s['index']} ({what}) of this {ext} file would be lost, "
                "so nothing was changed"
            )
    return plan


def _command(
    path: str,
    tmp: str,
    streams: list[dict],
    result: list[Track],
    plan: StreamPlan,
    change: TrackChange,
    mixed: list[Track],
) -> list[str]:
    ext = os.path.splitext(tmp)[1]
    specs = plan.map_args[1::2]
    videos = {f"0:{s['index']}" for s in streams if s.get("codec_type") == "video"}
    # Audio goes right after the picture: attachments must stay after the subtitles.
    at = max((i + 1 for i, spec in enumerate(specs) if spec in videos), default=0)
    specs[at:at] = ["[mix]" if t.ordinal == _MASTER else f"0:{t.index}" for t in result]

    args = ["ffmpeg", "-y", "-v", "error", "-nostdin"]
    if mixed:
        # A layer that half fails to decode would otherwise go missing from the mix unnoticed.
        args += ["-max_error_rate", "0.01"]
    args += ["-i", path]
    for track in mixed:
        # Or the AC-3 family's dynamic range compression is baked into the new track.
        if track.codec in ("ac3", "eac3"):
            args += ["-drc_scale", "0"]
        args += ["-i", path]
    if mixed:
        codec = master_codec(_codec_pairs(mixed), ext)
        args += ["-filter_complex", mix_filter(_mix_inputs(mixed), "mix", codec)]
    args += [a for spec in specs for a in ("-map", spec)]
    args += ["-map_metadata", "0", "-map_chapters", "0", "-c", "copy", *plan.stream_args]
    # Every track gets an explicit flag, or ffmpeg hands out a default of its own.
    for k, track in enumerate(result):
        args += [f"-disposition:a:{k}", "+default" if track.default else "-default"]
        if track.ordinal == _MASTER:
            args += master_codec_args(_codec_pairs(mixed), ext, str(k))
            args += [f"-metadata:s:a:{k}", f"language={track.language}"]
        elif track.ordinal in change.languages:
            args += [f"-metadata:s:a:{k}", f"language={change.languages[track.ordinal]}"]
    if ext in _MP4_FAMILY:
        # MP4 and MOV read a track title as `name` but only write it from `title`.
        tags = {f"0:{s['index']}": s["tags"] for s in streams}
        for i, spec in enumerate(specs):
            if name := tags.get(spec, {}).get("name"):
                args += [f"-metadata:s:{i}", f"title={name}"]
        # Without this the MP4 muxer drops the Dolby Vision box.
        args += ["-strict", "unofficial"]
        # The plan converts subtitles to mov_text, which the ones that got here already are.
        args += ["-c:s", "copy"]
    if ext == ".m4v":
        # ffmpeg's own .m4v muxer drops track titles and refuses HEVC.
        args += ["-f", "mp4"]
    return [*args, "-progress", "pipe:1", "-nostats", tmp]


def _stop_if_cancelled(job_id: int | None) -> None:
    if job_id is not None and should_cancel(job_id):
        raise TrackChangeError("Cancelled")


def _run(cmd: list[str], size: int, job_id: int | None, progress: Callable[[float], None]) -> None:
    """Run ffmpeg, reporting progress as bytes written over `size`: its `out_time` is N/A as soon
    as an attachment is mapped."""
    with (
        tempfile.TemporaryFile() as errors,
        subprocess.Popen(
            cmd, stdout=subprocess.PIPE, stderr=errors, text=True, errors="replace"
        ) as proc,
    ):
        watch = kill_on_cancel(proc, job_id) if job_id is not None else contextlib.nullcontext()
        try:
            with watch:
                for line in proc.stdout or ():
                    key, _, value = line.strip().partition("=")
                    if key == "total_size" and value.isdigit() and size > 0:
                        progress(min(int(value) / size, 0.99))
                proc.wait()
        finally:
            if proc.poll() is None:
                proc.kill()
        _stop_if_cancelled(job_id)
        if proc.returncode == _DECODE_ERRORS:
            raise TrackChangeError("The audio could not be decoded cleanly, so nothing was changed")
        if proc.returncode != 0:
            errors.seek(0)
            text = errors.read().decode(errors="replace").strip()
            raise TrackChangeError(text[-512:] or f"ffmpeg exit {proc.returncode}")


def _carry_boxes(path: str, tmp: str) -> None:
    """Put the source's metadata boxes and layout on the finished MP4-family file."""
    try:
        mp4_boxes.restore_metadata(path, tmp)
        lost = mp4_boxes.missing_metadata(path, tmp)
    except mp4_boxes.BoxError as exc:
        raise TrackChangeError(
            f"The file's metadata could not be copied ({exc}), so nothing was changed"
        ) from exc
    if lost:
        raise TrackChangeError(f"The metadata box {lost} would be lost, so nothing was changed")


def _check_layout(master: Track, mixed: list[Track], ext: str) -> None:
    """Refuse a combined track the encoder could not give its layout: AAC stores some with none,
    and a player then puts sound in the wrong speakers."""
    layout = mix_layout(_mix_inputs(mixed), master_codec(_codec_pairs(mixed), ext))
    if channel_layout(master.layout, master.channels) != layout:
        raise TrackChangeError(
            f"The combined track cannot keep the {layout} layout in this {ext} file, "
            "so nothing was changed"
        )


def _verify(
    path: str,
    tmp: str,
    result: list[Track],
    tags: dict,
    mixed: list[Track],
    job_id: int | None,
) -> None:
    streams, written = _probe(tmp)
    tracks = _audio_tracks(streams)
    if [t.language for t in tracks] != [t.language for t in result]:
        raise TrackChangeError(
            "The new file does not hold the expected audio tracks, "
            "so the original was left untouched"
        )
    if lost := sorted(tags.keys() - written.keys() - _MUXER_TAGS):
        raise TrackChangeError(f"The tag '{lost[0]}' would be lost, so nothing was changed")
    master = next((k for k, t in enumerate(result) if t.ordinal == _MASTER), None)
    if master is not None:
        _check_layout(tracks[master], mixed, os.path.splitext(path)[1].lower())
    problem = media_length.cut_short(path, tmp, video=True, job_id=job_id)
    # The picture outlasting the sound would hide a short mix from the check above.
    if not problem and master is not None:
        sources = [t.ordinal for t in mixed]
        problem = media_length.mix_short(path, sources, tmp, master, job_id=job_id)
    _stop_if_cancelled(job_id)
    if problem:
        raise TrackChangeError(problem)


def apply_change(
    path: str,
    change: TrackChange,
    *,
    job_id: int | None,
    progress: Callable[[float], None],
    note: Callable[[str, str], None],
) -> None:
    """Rewrite `path` with `change` made to its audio tracks, everything else copied. Blocking.

    Raises TrackChangeError, leaving the file as it was, also when a stream or tag would be lost."""
    _stop_if_cancelled(job_id)
    ext = os.path.splitext(path)[1].lower()
    if ext not in SUPPORTED_EXTS:
        raise TrackChangeError(f"Audio tracks cannot be changed in {ext or 'extensionless'} files")
    if reason := unwritable_folder(path):
        raise TrackChangeError(reason)
    streams, tags = _probe(path)
    tracks = _audio_tracks(streams)
    validate_change(tracks, change)
    result = _result(tracks, change)
    if ext == ".mov":
        # QuickTime's language codes have no `mul`; the muxer writes no tag for it.
        result = [
            replace(t, language="") if t.ordinal == _MASTER and t.language == "mul" else t
            for t in result
        ]

    mixed = _sources(path, tracks, change)
    _stop_if_cancelled(job_id)

    tmp = temp_sibling_path(path, ext, "compressing")
    cover_dir = tempfile.mkdtemp(prefix="covers_")
    try:
        plan = _plan(path, ext, cover_dir)
        cmd = _command(path, tmp, streams, result, plan, change, mixed)
        _run(cmd, os.path.getsize(path), job_id, progress)
        if ext in _MP4_FAMILY:
            _carry_boxes(path, tmp)
        _verify(path, tmp, result, tags, mixed, job_id)
        file_props.copy_props(path, tmp)
        if taken := replace_source(tmp, path, path, None):
            raise TrackChangeError(taken)
    except OSError as exc:
        raise TrackChangeError(f"The file could not be rewritten: {exc.strerror or exc}") from exc
    finally:
        shutil.rmtree(cover_dir, ignore_errors=True)
        with contextlib.suppress(OSError):
            os.remove(tmp)
