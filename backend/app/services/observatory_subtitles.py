"""Subtitles beside a listed video, found live with Parallax's own matching rules.

Observatory never lists subtitle files; a video's tracks are read from disk when it is opened.
The video itself is resolved through the catalogue (`observatory_files.resolve`), and a subtitle
is only ever served if it is one of that video's own tracks, compared by real path, and sits
inside the video's own folder tree (a link pointing elsewhere is left out). The search is
bounded (a few levels, a few hundred folders, no hidden folders) so a video at the top of a huge
library never walks all of it, and only `.srt` and `.vtt` are offered because only those convert.
"""

import os
from dataclasses import dataclass
from urllib.parse import quote

from app.services import observatory_files as files
from app.services.sandbox_common import is_hidden
from app.services.subtitle_service import find_all_subtitle_tracks, subtitle_to_vtt

PLAYABLE = (".srt", ".vtt")  # `subtitle_to_vtt` gives an empty WebVTT for anything else
MAX_DEPTH = 3  # folders below the video's own
MAX_FOLDERS = 300


@dataclass
class Track:
    sub: str  # the file's path relative to the video's folder, '/' separated
    lang: str
    label: str
    hearing_impaired: bool
    machine_made: bool
    real: str


def _search_dirs(video_dir: str) -> list[str]:
    """The video's folder and the visible folders below it, breadth first, within the bounds."""
    found = [video_dir]
    level = [video_dir]
    for _ in range(MAX_DEPTH):
        nxt = []
        for folder in level:
            try:
                with os.scandir(folder) as it:
                    names = sorted(
                        e.path
                        for e in it
                        if not is_hidden(e.name) and e.is_dir(follow_symlinks=False)
                    )
            except OSError:
                continue
            nxt.extend(names)
        found.extend(nxt)
        if len(found) >= MAX_FOLDERS:
            return found[:MAX_FOLDERS]
        level = nxt
    return found


def tracks_of(served: files.Served) -> list[Track]:
    """The video's own subtitle tracks, in Parallax's order, inside its folder tree only."""
    video_dir = os.path.dirname(served.real)
    base = os.path.realpath(video_dir)
    out = []
    found = find_all_subtitle_tracks(served.real, {video_dir: _search_dirs(video_dir)})
    for t in found:
        if not t["path"].lower().endswith(PLAYABLE):
            continue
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
