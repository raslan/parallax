"""What a player is sent when a file's own container misleads the browser.

WebKit guesses the length of Ogg Opus from the size and the early bitrate, so a seek lands in the
wrong place or restarts the track. An MP3 with no Xing header and a raw AAC stream state no length
at all, so every browser guesses it. A variable bitrate MP3 states its length but only a coarse
seek table, so a seek in a long one can miss by minutes. M4A indexes every packet, so such a file
is copied into it (never re-encoded) when it is played. The user's file is only read.

This is not a cache of anyone's library: it holds the last few files played, the least recently
used going first, is wiped at start-up and is cleared when a library is removed.
"""

import contextlib
import functools
import hashlib
import os
import re
import shutil
import sys
import threading
from dataclasses import dataclass

from mutagen import MutagenError
from mutagen.mp3 import MP3, BitrateMode

from app.config import DATA_DIR
from app.services import audio_scanner, media_serve_common
from app.services.thumbnail_common import evict, expire_failed, get_or_create

PLAY_DIR = os.path.join(DATA_DIR, "playback-copies")
# The playing and the next track, for two browsers, with room for a skip back.
KEEP_FILES = 6
_RETRY_AFTER = 600  # a failed copy is not retried for this long
_NAME = re.compile(r"[0-9a-f]{40}(\.\d+\.tmp)?\.m4a")
_OGG = {".ogg", ".oga"}
_LOOKED_AT = {".opus", *_OGG, *audio_scanner.GUESSABLE_EXTENSIONS}
_LOCKS = [threading.Lock() for _ in range(8)]
_SEMAPHORE = threading.Semaphore(2)


# `0:s:a:0` too: Ogg keeps its tags on the stream. `-strict -1`: the MP4 writer otherwise
# refuses MP3 below 16 kHz, common in voice recordings.
_M4A_ARGS = (
    "-map_metadata", "0", "-map_metadata", "0:s:a:0",
    "-movflags", "+faststart+use_metadata_tags", "-strict", "-1", "-f", "mp4",
)  # fmt: skip


@dataclass
class PlaybackCopy:
    path: str
    media_type: str
    # The copy's size under the source's mtime: what the response's validators are made from, so
    # a copy made again answers a resumed request the same.
    stat: os.stat_result


class _Unreadable(Exception):
    """The probe failed: say nothing, and ask again next time."""


def _variable_bitrate(path: str) -> bool:
    try:
        return MP3(path).info.bitrate_mode in (BitrateMode.VBR, BitrateMode.ABR)
    except (MutagenError, OSError):
        return False


@functools.lru_cache(maxsize=512)
def _needs_copy(path: str, size: int, mtime_ns: int) -> bool:
    """`size` and `mtime_ns` make a changed file be looked at again."""
    extension = os.path.splitext(path)[1].lower()
    if extension == ".opus":
        return True
    probed = audio_scanner.probe_audio(path)
    if not probed:
        raise _Unreadable
    if extension in _OGG:
        streams = probed.get("streams") or [{}]
        return streams[0].get("codec_name") == "opus"
    container = probed.get("format", {}).get("format_name")  # whatever the name says
    if probed.get("length_estimated"):
        return container in ("mp3", "aac")
    return container == "mp3" and _variable_bitrate(path)


def playback_copy(src: str) -> PlaybackCopy | None:
    """The copy to send instead of `src`, made now if it is not there; None to send `src`
    itself (it needs no copy, or one could not be made). Blocking."""
    if os.path.splitext(src)[1].lower() not in _LOOKED_AT:
        return None
    try:
        st = os.stat(src)
        needed = _needs_copy(src, st.st_size, st.st_mtime_ns)
    except (OSError, _Unreadable):
        return None
    if not needed:
        return None
    key = hashlib.sha1(
        f"{src}|{st.st_size}|{st.st_mtime_ns}".encode("utf-8", "surrogateescape"),
        usedforsecurity=False,
    ).hexdigest()
    out = os.path.join(PLAY_DIR, f"{key}.m4a")
    failed = f"{out}.failed"
    expire_failed(failed, _RETRY_AFTER)

    def generate() -> bool:
        os.makedirs(PLAY_DIR, exist_ok=True)
        tmp = os.path.join(PLAY_DIR, f"{key}.{threading.get_ident()}.tmp.m4a")
        if not media_serve_common.remux_audio(src, tmp, list(_M4A_ARGS)):
            return False
        os.replace(tmp, out)
        evict(PLAY_DIR, _NAME, max_files=KEEP_FILES, max_bytes=sys.maxsize)
        return True

    def used(path: str) -> None:
        if path == out:  # eviction goes by mtime; a failure marker keeps its own age
            with contextlib.suppress(OSError):
                os.utime(path)

    try:
        for _ in range(2):  # another build may evict it between "made" and "opened"
            path = get_or_create(
                out,
                generate,
                semaphore=_SEMAPHORE,
                lock=lambda: _LOCKS[int(key, 16) % len(_LOCKS)],
                failed_path=failed,
                on_hit=used,
            )
            if path is None:
                return None
            if os.path.exists(path):
                made = os.stat(path)
                dated = os.stat_result((*made[:8], st.st_mtime, made[9]))
                return PlaybackCopy(path, "audio/mp4", dated)
    except OSError:
        pass
    return None


def clear() -> None:
    """Delete every copy, waiting for any being made so none appears afterwards."""
    for lock in _LOCKS:
        lock.acquire()
    try:
        shutil.rmtree(PLAY_DIR, ignore_errors=True)
        _needs_copy.cache_clear()
    finally:
        for lock in _LOCKS:
            lock.release()
