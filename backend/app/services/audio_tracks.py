"""Change the audio tracks of a video file in place: default, removal and language tags."""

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

import mutagen

from app.services import audio_tags, file_props, media_length
from app.services.audio_mix import normalize_language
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


@dataclass(frozen=True)
class TrackChange:
    expect: tuple[str, ...]  # normalized language per audio track, file order
    remove: frozenset[int] = frozenset()
    combine: tuple[int, ...] = ()
    default: int | Literal["master"] | None = None
    languages: Mapping[int, str] = field(default_factory=dict)  # ordinal -> ISO 639-2


def _lower_keys(tags: dict | None) -> dict:
    return {str(k).lower(): v for k, v in (tags or {}).items()}


def _probe(path: str) -> tuple[list[dict], dict]:
    """Every stream of `path` and the file's own tags, with the tag names lower-cased."""
    entries = (
        "stream=index,codec_type,codec_name,channels,sample_rate"
        ":stream_tags:stream_disposition=default:format_tags"
    )
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", entries, "-of", "json", path],
            capture_output=True,
            text=True,
            errors="replace",
            timeout=30,
            check=True,
        ).stdout
        data = json.loads(out)
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        raise TrackChangeError("The file could not be read") from exc
    streams = [{**s, "tags": _lower_keys(s.get("tags"))} for s in data.get("streams", [])]
    return streams, _lower_keys(data.get("format", {}).get("tags"))


def _audio_tracks(streams: list[dict]) -> list[Track]:
    audio = [s for s in streams if s.get("codec_type") == "audio"]
    return [
        Track(
            ordinal=ordinal,
            index=s["index"],
            codec=s.get("codec_name") or "",
            channels=_int_or_none(s.get("channels")) or 0,
            sample_rate=_int_or_none(s.get("sample_rate")),
            language=normalize_language(s["tags"].get("language")),
            # MP4 and MOV hand a track's title back as `name`.
            title=s["tags"].get("title") or s["tags"].get("name"),
            default=bool((s.get("disposition") or {}).get("default")),
        )
        for ordinal, s in enumerate(audio)
    ]


def probe_tracks(path: str) -> list[Track]:
    return _audio_tracks(_probe(path)[0])


def _result(tracks: list[Track], change: TrackChange) -> list[Track]:
    """The audio tracks as the file will hold them after `change`, in output order."""
    kept = [
        replace(t, language=normalize_language(change.languages.get(t.ordinal, t.language)))
        for t in tracks
        if t.ordinal not in change.remove
    ]
    if change.default is not None:
        kept.sort(key=lambda t: t.ordinal != change.default)
        return [replace(t, default=t.ordinal == change.default) for t in kept]
    if any(t.default for t in tracks) and not any(t.default for t in kept):
        kept[0] = replace(kept[0], default=True)
    return kept


def validate_change(tracks: list[Track], change: TrackChange) -> None:
    """Raise TrackChangeError unless `change` can be made to a file holding `tracks`."""
    if tuple(map(normalize_language, change.expect)) != tuple(t.language for t in tracks):
        raise TrackChangeError("The file's audio tracks changed, so nothing was changed")
    if change.combine or change.default == "master":
        raise TrackChangeError("Combining audio tracks is not supported yet")
    named = {*change.remove, *change.languages}
    if change.default is not None:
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
    keys_metadata: bool,
) -> list[str]:
    ext = os.path.splitext(tmp)[1]
    specs = plan.map_args[1::2]
    videos = {f"0:{s['index']}" for s in streams if s.get("codec_type") == "video"}
    # Audio goes right after the picture: attachments must stay after the subtitles.
    at = max((i + 1 for i, spec in enumerate(specs) if spec in videos), default=0)
    specs[at:at] = [f"0:{t.index}" for t in result]

    args = ["ffmpeg", "-y", "-v", "error", "-nostdin", "-i", path]
    args += [a for spec in specs for a in ("-map", spec)]
    args += ["-map_metadata", "0", "-map_chapters", "0", "-c", "copy", *plan.stream_args]
    # Every track gets an explicit flag, or ffmpeg hands out a default of its own.
    for k, track in enumerate(result):
        args += [f"-disposition:a:{k}", "+default" if track.default else "-default"]
        if track.ordinal in change.languages:
            args += [f"-metadata:s:a:{k}", f"language={change.languages[track.ordinal]}"]
    if ext in _MP4_FAMILY:
        # MP4 and MOV read a track title as `name` but only write it from `title`.
        tags = {f"0:{s['index']}": s["tags"] for s in streams}
        for i, spec in enumerate(specs):
            if name := tags[spec].get("name"):
                args += [f"-metadata:s:{i}", f"title={name}"]
        # Without this the MP4 muxer drops the Dolby Vision box.
        args += ["-strict", "unofficial"]
        # The plan converts subtitles to mov_text, which the ones that got here already are.
        args += ["-c:s", "copy"]
        if keys_metadata:
            # QuickTime `keys` tags are dropped without the flag.
            args += ["-movflags", "use_metadata_tags"]
            brands = ("major_brand", "minor_version", "compatible_brands")
            args += [a for tag in brands for a in ("-metadata", f"{tag}=")]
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
        if proc.returncode != 0:
            errors.seek(0)
            text = errors.read().decode(errors="replace").strip()
            raise TrackChangeError(text[-512:] or f"ffmpeg exit {proc.returncode}")


def _carry_atoms(path: str, tmp: str) -> None:
    try:
        audio_tags.copy_mp4_atoms(path, tmp)
    except mutagen.MutagenError as exc:
        raise TrackChangeError(
            "The file's tags could not be copied, so nothing was changed"
        ) from exc


def _verify(path: str, tmp: str, result: list[Track], tags: dict, job_id: int | None) -> None:
    streams, written = _probe(tmp)
    if [t.language for t in _audio_tracks(streams)] != [t.language for t in result]:
        raise TrackChangeError(
            "The new file does not hold the expected audio tracks, "
            "so the original was left untouched"
        )
    if lost := sorted(tags.keys() - written.keys() - _MUXER_TAGS):
        raise TrackChangeError(f"The tag '{lost[0]}' would be lost, so nothing was changed")
    problem = media_length.cut_short(path, tmp, video=True, job_id=job_id)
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

    tmp = temp_sibling_path(path, ext, "compressing")
    cover_dir = tempfile.mkdtemp(prefix="covers_")
    try:
        plan = _plan(path, ext, cover_dir)
        keys_metadata = any(tag.startswith("com.") for tag in tags)
        cmd = _command(path, tmp, streams, result, plan, change, keys_metadata)
        _run(cmd, os.path.getsize(path), job_id, progress)
        if ext in _MP4_FAMILY:
            _carry_atoms(path, tmp)
        _verify(path, tmp, result, tags, job_id)
        file_props.copy_props(path, tmp)
        if taken := replace_source(tmp, path, path, None):
            raise TrackChangeError(taken)
    except OSError as exc:
        raise TrackChangeError(f"The file could not be rewritten: {exc.strerror or exc}") from exc
    finally:
        shutil.rmtree(cover_dir, ignore_errors=True)
        with contextlib.suppress(OSError):
            os.remove(tmp)
