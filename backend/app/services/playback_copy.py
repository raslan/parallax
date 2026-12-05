"""What a player is sent when a file's own container misleads the browser.

WebKit guesses the length of Ogg Opus from the size and the early bitrate, so a seek lands in the
wrong place or restarts the track. An MP3 with no Xing header and a raw AAC stream state no length
at all, so every browser guesses it. The same packets in a form that states the length play and
seek correctly, so such a file is copied (never re-encoded) when it is played: Opus and AAC into
M4A, MP3 into an MP3 with a Xing header. The user's file is only read.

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

from app.config import DATA_DIR
from app.services import audio_scanner, media_serve_common
from app.services.thumbnail_common import evict, expire_failed, get_or_create

PLAY_DIR = os.path.join(DATA_DIR, "playback-copies")
# The playing and the next track, for two browsers, with room for a skip back.
KEEP_FILES = 6
_RETRY_AFTER = 600  # a failed copy is not retried for this long
_NAME = re.compile(r"[0-9a-f]{40}(\.\d+\.tmp)?\.(m4a|mp3)")
_OGG = {".ogg", ".oga"}
_LOOKED_AT = {".opus", *_OGG, *audio_scanner.GUESSABLE_EXTENSIONS}
_LOCKS = [threading.Lock() for _ in range(8)]
_SEMAPHORE = threading.Semaphore(2)


@dataclass(frozen=True)
class _Form:
    extension: str
    media_type: str
    args: tuple[str, ...]


# `0:s:a:0` too: Ogg keeps its tags on the stream.
_M4A = _Form(
    "m4a",
    "audio/mp4",
    (
        "-map_metadata", "0", "-map_metadata", "0:s:a:0",
        "-movflags", "+faststart+use_metadata_tags", "-f", "mp4",
    ),
)  # fmt: skip
# ffmpeg writes the Xing header, which states the length, by default.
_MP3 = _Form("mp3", "audio/mpeg", ("-map_metadata", "0", "-f", "mp3"))


@dataclass
class PlaybackCopy:
    path: str
    media_type: str
    # The copy's size under the source's mtime: what the response's validators are made from, so
    # a copy made again answers a resumed request the same.
    stat: os.stat_result


class _Unreadable(Exception):
    """The probe failed: say nothing, and ask again next time."""


@functools.lru_cache(maxsize=512)
def _form_of(path: str, size: int, mtime_ns: int) -> _Form | None:
    """The form `path` must be copied into, or None to serve it as it is. `size` and
    `mtime_ns` make a changed file be looked at again."""
    extension = os.path.splitext(path)[1].lower()
    if extension == ".opus":
        return _M4A
    probed = audio_scanner.probe_audio(path)
    if not probed:
        raise _Unreadable
    if extension in _OGG:
        streams = probed.get("streams") or [{}]
        return _M4A if streams[0].get("codec_name") == "opus" else None
    if probed.get("length_estimated"):  # read from ffprobe, whatever the name says
        return {"mp3": _MP3, "aac": _M4A}.get(probed.get("format", {}).get("format_name"))
    return None


def playback_copy(src: str) -> PlaybackCopy | None:
    """The copy to send instead of `src`, made now if it is not there; None to send `src`
    itself (it needs no copy, or one could not be made). Blocking."""
    if os.path.splitext(src)[1].lower() not in _LOOKED_AT:
        return None
    try:
        st = os.stat(src)
        form = _form_of(src, st.st_size, st.st_mtime_ns)
    except (OSError, _Unreadable):
        return None
    if form is None:
        return None
    key = hashlib.sha1(
        f"{src}|{st.st_size}|{st.st_mtime_ns}".encode("utf-8", "surrogateescape")
    ).hexdigest()
    out = os.path.join(PLAY_DIR, f"{key}.{form.extension}")
    failed = f"{out}.failed"
    expire_failed(failed, _RETRY_AFTER)

    def generate() -> bool:
        os.makedirs(PLAY_DIR, exist_ok=True)
        tmp = os.path.join(PLAY_DIR, f"{key}.{threading.get_ident()}.tmp.{form.extension}")
        if not media_serve_common.remux_audio(src, tmp, list(form.args)):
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
                return PlaybackCopy(path, form.media_type, dated)
    except OSError:
        pass
    return None


def clear() -> None:
    """Delete every copy, waiting for any being made so none appears afterwards."""
    for lock in _LOCKS:
        lock.acquire()
    try:
        shutil.rmtree(PLAY_DIR, ignore_errors=True)
        _form_of.cache_clear()
    finally:
        for lock in _LOCKS:
            lock.release()
