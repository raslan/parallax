"""Splice's "Keep subtitles": each file's text subtitles joined into one plain track per language
and title, shifted by the length of the files before it."""

import os
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from itertools import pairwise

from app.services.audio_mix import normalize_language, track_title
from app.services.srt_io import Cue, decode_srt, parse_srt, write_srt

_TEXT_CODECS = frozenset({"subrip", "srt", "ass", "ssa", "webvtt", "mov_text", "text"})
_STYLED_CODECS = frozenset({"ass", "ssa"})
_OUTPUT_CODECS = {
    ".mkv": "srt",
    ".mp4": "mov_text",
    ".m4v": "mov_text",
    ".mov": "mov_text",
    ".webm": "webvtt",
}
# What SubRip keeps of ASS styling that is not wanted: font tags and override blocks.
_STYLING = re.compile(r"</?font[^>]*>|\{\\[^}]*\}")
# An ASS vector drawing comes through as its coordinates.
_DRAWING = re.compile(r"^m -?\d+ -?\d+( [mnlbspc]| -?\d+)+$")


@dataclass(frozen=True)
class SubtitleStream:
    ordinal: int
    codec: str
    language: str
    title: str


@dataclass(frozen=True)
class JoinedTrack:
    language: str
    title: str
    sources: tuple[int | None, ...]  # each file's subtitle ordinal, None where it has none


@dataclass(frozen=True)
class SubtitlePlan:
    tracks: tuple[JoinedTrack, ...] = ()
    notes: tuple[str, ...] = ()


def parse_subtitles(streams: list[dict]) -> tuple[SubtitleStream, ...]:
    found = [s for s in streams if s.get("codec_type") == "subtitle"]
    return tuple(
        SubtitleStream(
            i,
            str(s.get("codec_name")),
            normalize_language((s.get("tags") or {}).get("language")),
            track_title(s.get("tags")) or "",
        )
        for i, s in enumerate(found)
    )


def codec_for(ext: str) -> str:
    return _OUTPUT_CODECS[ext.lower()]


def plan_subtitles(per_file: Sequence[Sequence[SubtitleStream]], ext: str) -> SubtitlePlan:
    """Which joined tracks an `ext` merge gets. Files match by language, title, then position
    among equals."""
    streams = [s for file in per_file for s in file]
    if not streams:
        return SubtitlePlan()
    if ext.lower() not in _OUTPUT_CODECS:
        return SubtitlePlan(notes=(f"Subtitles are left out: {ext} cannot hold them",))
    notes = []
    if any(s.codec in _STYLED_CODECS for s in streams):
        notes.append("Subtitle styling will be lost")
    if any(s.codec not in _TEXT_CODECS for s in streams):
        notes.append("Picture subtitles are left out")

    keys: dict[tuple[str, str, int], list[int | None]] = {}
    for f, file in enumerate(per_file):
        seen: dict[tuple[str, str], int] = {}
        for s in file:
            if s.codec not in _TEXT_CODECS:
                continue
            nth = seen.get((s.language, s.title), 0)
            seen[(s.language, s.title)] = nth + 1
            sources = keys.setdefault((s.language, s.title, nth), [None] * len(per_file))
            sources[f] = s.ordinal
    tracks = tuple(JoinedTrack(k[0], k[1], tuple(v)) for k, v in keys.items())
    return SubtitlePlan(tracks, tuple(notes))


def plain_text(text: str) -> str:
    lines = (line.strip() for line in _STYLING.sub("", text).split("\n"))
    return "\n".join(line for line in lines if line and not _DRAWING.match(line))


def join_cues(parts: Sequence[tuple[list[Cue], float]]) -> list[Cue]:
    """`(cues, duration)` of each file in merge order, as one list of cues."""
    joined, offset = [], 0.0
    for cues, duration in parts:
        joined += [
            Cue(offset + c.start, offset + min(c.end, duration), c.text)
            for c in cues
            if c.start < duration
        ]
        offset += duration
    return joined


def one_at_a_time(cues: list[Cue]) -> list[Cue]:
    """The same words with no two cues overlapping: mov_text gives the first of two lines that
    start together no time at all."""
    edges = sorted({t for c in cues for t in (c.start, c.end)})
    out: list[Cue] = []
    for start, end in pairwise(edges):
        words = "\n".join(c.text for c in cues if c.start <= start and c.end >= end)
        if not words:
            continue
        if out and out[-1].end == start and out[-1].text == words:
            out[-1] = Cue(out[-1].start, end, words)
        else:
            out.append(Cue(start, end, words))
    return out


def _extract(path: str, ordinal: int, out: str, run: Callable[[list[str]], None]) -> list[Cue]:
    run(["ffmpeg", "-v", "error", "-y", "-i", path, "-map", f"0:s:{ordinal}", "-c:s", "srt", out])
    with open(out, "rb") as fh:
        cues = parse_srt(decode_srt(fh.read()))
    plain = (Cue(c.start, c.end, plain_text(c.text)) for c in cues)
    return [c for c in plain if c.text]


def build_joined(
    paths: list[str],
    durations: list[float],
    plan: SubtitlePlan,
    folder: str,
    run: Callable[[list[str]], None],
    *,
    ext: str,
) -> list[tuple[JoinedTrack, str]]:
    """Writes each planned track as a .srt in `folder`; a track with no words is left out.
    `run` runs an ffmpeg command."""
    joined = []
    for n, track in enumerate(plan.tracks):
        parts = []
        for f, (path, ordinal) in enumerate(zip(paths, track.sources, strict=True)):
            cues = []
            if ordinal is not None:
                cues = _extract(path, ordinal, os.path.join(folder, f"{n}-{f}.srt"), run)
            parts.append((cues, durations[f]))
        cues = join_cues(parts)
        if cues and codec_for(ext) == "mov_text":
            cues = one_at_a_time(cues)
        if not cues:
            continue
        out = os.path.join(folder, f"joined-{n}.srt")
        with open(out, "w", encoding="utf-8") as fh:
            fh.write(write_srt(cues))
        joined.append((track, out))
    return joined
