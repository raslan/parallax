"""Subtitles beside a listed video, found live with Parallax's own matching rules.

Observatory never lists subtitle files; a video's tracks are read from disk when it is opened.
The video itself is resolved through the catalogue (`observatory_files.resolve`), and a subtitle
is only ever served if it is one of that video's own tracks, compared by real path, and sits
inside the video's own folder tree (a link pointing elsewhere is left out).
"""

import os
from dataclasses import dataclass
from urllib.parse import quote

from app.services import observatory_files as files
from app.services.subtitle_service import find_all_subtitle_tracks, subtitle_to_vtt


@dataclass
class Track:
    sub: str  # the file's path relative to the video's folder, '/' separated
    lang: str
    label: str
    hearing_impaired: bool
    machine_made: bool
    real: str


def tracks_of(served: files.Served) -> list[Track]:
    """The video's own subtitle tracks, in Parallax's order, inside its folder tree only."""
    video_dir = os.path.dirname(served.real)
    base = os.path.realpath(video_dir)
    out = []
    for t in find_all_subtitle_tracks(served.real):
        real = os.path.realpath(t["path"])
        if not real.startswith(base + os.sep) or not os.path.isfile(real):
            continue
        rel = os.path.relpath(t["path"], video_dir).replace(os.sep, "/")
        out.append(
            Track(rel, t["lang"], t["label"], t["hearing_impaired"], t["machine_made"], real)
        )
    return out


def track_url(served: files.Served, track: Track) -> str:
    return (
        f"/api/observatory/subtitle?path={quote(served.rel, safe='')}"
        f"&root={served.root_id}&sub={quote(track.sub, safe='')}"
    )


def vtt_of(served: files.Served, sub: str) -> str | None:
    """The WebVTT text of one of the video's tracks, or None when `sub` is not one of them."""
    for t in tracks_of(served):
        if t.sub == sub:
            return subtitle_to_vtt(t.real)
    return None
