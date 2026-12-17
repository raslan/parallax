"""Reading a video, channel or playlist link: what it is, a channel's playlists, and its videos."""

import json
import subprocess
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlparse

from app.services import node_runtime, ytdlp

PROBE_TIMEOUT = 90
LIST_TIMEOUT = 600
_YOUTUBE_CHANNEL_PREFIXES = ("/@", "/channel/", "/c/", "/user/")
_UNAVAILABLE = ("private", "needs_auth", "subscriber_only", "premium_only")
_TAB_NAMES = ("videos", "shorts", "streams", "playlists", "featured", "live", "podcasts")


class ListingError(Exception):
    """A link that cannot be used as a source; the message is plain English for the person."""


@dataclass
class PlaylistRef:
    id: str
    title: str
    url: str


@dataclass
class Probe:
    kind: Literal["channel", "playlist", "video"]
    id: str
    title: str
    playlists: list[PlaylistRef]
    extractor: str
    supports_sections: bool


@dataclass
class Entry:
    video_id: str
    title: str | None
    url: str
    index: int
    duration: float | None
    thumbnail: str | None
    uploader: str | None
    section: Literal["videos", "shorts", "live"]


def _dump(url: str, timeout: int = PROBE_TIMEOUT) -> dict:
    if url.lstrip().startswith("-"):
        raise ListingError("That is not a link to a video, channel or playlist.")
    node_runtime.try_install()
    try:
        result = ytdlp.run(
            ["--dump-single-json", "--flat-playlist", "--no-warnings", "--", url], timeout
        )
    except subprocess.TimeoutExpired:
        raise ListingError("The site took too long to answer. Try again in a moment.") from None
    except OSError:
        raise ListingError("The downloader could not be started.") from None
    if result.returncode != 0 or not result.stdout.strip():
        raise ListingError(
            "That link could not be read. It may be private, deleted, or not a video, channel "
            "or playlist."
        )
    try:
        data = json.loads(result.stdout.strip())
    except json.JSONDecodeError:
        raise ListingError("The site sent back something that could not be understood.") from None
    return data if isinstance(data, dict) else {}


def _is_youtube(extractor: str) -> bool:
    return extractor.lower().startswith("youtube")


def _is_youtube_url(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host == "youtu.be" or host == "youtube.com" or host.endswith(".youtube.com")


def _is_playlist_url(url: str) -> bool:
    parsed = urlparse(url)
    return "list=" in parsed.query or parsed.path.rstrip("/").endswith("/playlist")


def _channel_root(url: str) -> str:
    base = url.split("?")[0].rstrip("/")
    head, _, tail = base.rpartition("/")
    return head if tail in _TAB_NAMES and head.count("/") >= 3 else base


def _playlists_of(channel_url: str) -> list[PlaylistRef]:
    try:
        data = _dump(channel_url.rstrip("/") + "/playlists")
    except ListingError:
        return []
    refs = []
    for e in data.get("entries") or []:
        if not e or not e.get("id"):
            continue
        refs.append(
            PlaylistRef(
                id=e["id"],
                title=e.get("title") or e["id"],
                url=e.get("url") or f"https://www.youtube.com/playlist?list={e['id']}",
            )
        )
    return refs


def _is_playlist_dump(data: dict) -> bool:
    return data.get("_type") == "playlist"


def _probe_video(data: dict, url: str) -> Probe:
    if not data.get("id"):
        raise ListingError("That link could not be read. It may be private or deleted.")
    if data.get("availability") in _UNAVAILABLE:
        raise ListingError("That video is private or limited to members, so it cannot be added.")
    extractor = data.get("extractor_key") or data.get("extractor") or ""
    return Probe("video", str(data["id"]), data.get("title") or url, [], extractor, False)


def probe_url(url: str, *, playlists: bool = True) -> Probe:
    """What a link is: a channel, a playlist or one video. `playlists=False` skips the channel's
    playlist lookup for callers that only need the kind and title."""
    data = _dump(url)
    if not _is_playlist_dump(data):
        return _probe_video(data, url)
    extractor = data.get("extractor_key") or data.get("extractor") or ""
    kind: Literal["channel", "playlist"] = (
        "playlist" if data.get("webpage_url_basename") == "playlist" else "channel"
    )
    title = data.get("title") or ""
    refs: list[PlaylistRef] = []
    if kind == "channel":
        title = data.get("channel") or data.get("uploader") or title
        if playlists and _is_youtube(extractor):
            refs = _playlists_of(data.get("channel_url") or _channel_root(url))
    return Probe(
        kind=kind,
        id=str(data.get("id") or ""),
        title=title or url,
        playlists=refs,
        extractor=extractor,
        supports_sections=_is_youtube(extractor),
    )


def _thumbnail(e: dict) -> str | None:
    if e.get("thumbnail"):
        return e["thumbnail"]
    thumbs = [t for t in e.get("thumbnails") or [] if t.get("url")]
    return thumbs[-1]["url"] if thumbs else None


def _entries(
    url: str, section: Literal["videos", "shorts", "live"], *, required: bool
) -> list[Entry]:
    try:
        data = _dump(url, LIST_TIMEOUT)
    except ListingError:
        if required:
            raise
        return []
    # A link to one video dumps the video itself, with no entries.
    items = data.get("entries") or [] if _is_playlist_dump(data) else [data]
    out = []
    for i, e in enumerate(items, start=1):
        if not e or not e.get("id"):
            continue
        out.append(
            Entry(
                video_id=str(e["id"]),
                title=e.get("title"),
                url=e.get("url")
                or e.get("webpage_url")
                or f"https://www.youtube.com/watch?v={e['id']}",
                index=i,
                duration=e.get("duration"),
                thumbnail=_thumbnail(e),
                uploader=e.get("uploader") or e.get("channel"),
                section=section,
            )
        )
    return out


def has_sections(url: str) -> bool:
    """Whether the link is a YouTube channel, the only kind with Shorts and live tabs."""
    return (
        _is_youtube_url(url)
        and not _is_playlist_url(url)
        and urlparse(url).path.startswith(_YOUTUBE_CHANNEL_PREFIXES)
    )


def list_entries(url: str, *, shorts: bool, live: bool) -> list[Entry]:
    """A playlist's videos, or a channel's Videos tab plus the Shorts and Streams tabs when asked.
    The two extra tabs exist only on YouTube; elsewhere the ticks are ignored."""
    if not has_sections(url):
        return _entries(url, "videos", required=True)
    root = _channel_root(url)
    found = _entries(root + "/videos", "videos", required=True)
    if shorts:
        found += _entries(root + "/shorts", "shorts", required=False)
    if live:
        found += _entries(root + "/streams", "live", required=False)
    return found


def list_section(url: str, section: Literal["shorts", "live"]) -> list[Entry]:
    """One extra tab of a channel; empty for a link without them. Unlike a sync, a tab that
    cannot be read raises ListingError, so a caller can tell nothing from unknown."""
    if not has_sections(url):
        return []
    tab = "shorts" if section == "shorts" else "streams"
    return _entries(_channel_root(url) + "/" + tab, section, required=True)
