"""What a link pasted on the Downloads page holds, and the folder its videos go in."""

import json
import logging
import os
import subprocess
import unicodedata
from typing import Literal

from app.services import ytdlp
from app.services.download_common import is_channel_dump, is_channel_url, is_playlist_url

logger = logging.getLogger(__name__)

PROBE_TIMEOUT = 60
LIST_TIMEOUT = 180  # a channel lists about 70 videos a second
FOLDER_KEY = "_playlist_folder"


class ProbeError(Exception):
    """The link could not be read, so whether it is a playlist is unknown."""


def _safe_dirname(name: str) -> str:
    name = unicodedata.normalize("NFC", name)
    for ch in r'\/:*?"<>|':
        name = name.replace(ch, "_")
    name = name.strip(". ")
    return name[:100] or "playlist"


def unique_playlist_dir(output_dir: str, title: str) -> str:
    """Return a non-colliding playlist directory path under output_dir for *title*.

    Sites that don't expose a playlist title (flat-playlist dump has no
    "title"/"uploader") all fall back to the same generic "playlist" name via
    _safe_dirname — without this, two unrelated playlists would land in and
    mix files in the same folder.
    """
    safe = _safe_dirname(title)
    candidate = os.path.join(output_dir, safe)
    if not os.path.exists(candidate):
        return candidate
    n = 2
    while True:
        numbered = os.path.join(output_dir, f"{safe} ({n})")
        if not os.path.exists(numbered):
            return numbered
        n += 1


def _looks_like(url: str) -> Literal["channel", "playlist"] | None:
    link = url if "://" in url else f"https://{url}"
    try:
        if is_channel_url(link):
            return "channel"
        return "playlist" if is_playlist_url(link) else None
    except ValueError:  # a malformed address
        return None


def folder_kind(url: str) -> str:
    """The FOLDER_KEY option of a link that could not be read."""
    return _looks_like(url) or "playlist"


def folder_template(kind: str | None) -> str:
    """The output template's folder for a link that could not be read: the downloader names it
    itself, and leaves it empty for a single video."""
    if kind == "channel":
        return "%(playlist_channel,playlist_uploader,playlist_title|)s/"
    return "%(playlist_title|)s/" if kind == "playlist" else ""


def _dump(url: str) -> dict:
    timeout = LIST_TIMEOUT if _looks_like(url) else PROBE_TIMEOUT
    try:
        result = ytdlp.run(["--dump-single-json", "--flat-playlist", "--no-warnings", url], timeout)
    except subprocess.TimeoutExpired:
        raise ProbeError(f"no answer in {timeout} s") from None
    except (OSError, ValueError):
        raise ProbeError("the downloader could not be run") from None
    if result.returncode != 0 or not result.stdout.strip():
        raise ProbeError(f"the downloader stopped with code {result.returncode}")
    try:
        data = json.loads(result.stdout.strip())
    except json.JSONDecodeError:
        raise ProbeError("the answer could not be understood") from None
    if not isinstance(data, dict):
        raise ProbeError("the answer could not be understood")
    return data


def _channel_entries(data: dict) -> list[dict]:
    """A channel's own address lists its tabs, each holding its videos."""
    found: list[dict] = []
    for entry in data.get("entries") or []:
        if entry and entry.get("_type") == "playlist":
            found += entry.get("entries") or []
        else:
            found.append(entry)
    return found


def fetch_playlist_info(url: str) -> dict | None:
    """Read *url* as a playlist or channel. None for a single video. Blocking.

    Returns a dict with keys:
      playlist_id: str
      playlist_ids: set[str], every id the same list may have been queued under
      playlist_title: str
      is_channel: bool
      own_videos: bool, whether every entry is a video of the channel itself
      entries: list[{"url": str, "title": str | None, "index": int}]

    Raises ProbeError when the link could not be read.
    """
    try:
        data = _dump(url)
    except ProbeError as exc:
        logger.warning("Could not check a pasted link for a playlist: %s", exc)
        raise
    if data.get("_type") != "playlist":
        return None

    is_channel = is_channel_dump(data)
    listed = _channel_entries(data) if is_channel else data.get("entries") or []
    entries = []
    for i, entry in enumerate(listed):
        video_url = entry and (entry.get("url") or entry.get("webpage_url"))
        if video_url:
            entries.append({"url": video_url, "title": entry.get("title"), "index": i + 1})
    if not entries:
        raise ProbeError("the list is empty")

    title = data.get("title") or data.get("uploader") or "playlist"
    list_id = data.get("id") or data.get("webpage_url") or url
    ids = {list_id}
    if is_channel:
        title = data.get("channel") or data.get("uploader") or title
        list_id = data.get("channel_id") or list_id
        ids.add(list_id)
    return {
        "playlist_id": list_id,
        "playlist_ids": ids,
        "playlist_title": title,
        "is_channel": is_channel,
        "own_videos": is_channel and all(e and e.get("ie_key") == "Youtube" for e in listed),
        "entries": entries,
    }
