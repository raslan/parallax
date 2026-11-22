"""Loopback HLS server that serves a clean copy of a stream whose segments carry
junk bytes in front of the real MPEG-TS data (e.g. a fake PNG header and an
``.image`` file name).

ffmpeg and yt-dlp's own HLS downloader are pointed at ``http://127.0.0.1:<port>/``
instead of the site. The playlist is rewritten so every segment URL ends in
``.ts``; each segment is fetched from the real site when asked for and cut at its
first real MPEG-TS packet. Keys, init segments and sub-playlists are passed
through untouched, so the downloader still does all the real HLS work.

The server listens on 127.0.0.1 only and serves nothing but the URLs found in the
one playlist it was started for.
"""

import logging
import re
import sys
import threading
from collections import OrderedDict
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urljoin, urlsplit

from app.services.hls_common import FetchError, fetch_bytes, ts_start

logger = logging.getLogger(__name__)

URI_ATTR = re.compile(r'URI="([^"]+)"')
ROOT_PATH = "/index.m3u8"
_CACHE_SEGMENTS = 6  # a downloader may ask for the same segment twice (probe + read)
# A body over these is refused, so a broken or hostile site cannot fill memory.
_MAX_PLAYLIST = 2 * 1024 * 1024
_MAX_RAW = 4 * 1024 * 1024  # keys, init segments, sub-playlists' companions
_MAX_SEGMENT = 64 * 1024 * 1024
# Playlists whose offsets or live edge the cleaning would break: refused with a clear 502.
_UNSUPPORTED = ("#EXT-X-BYTERANGE", "#EXT-X-PART", "#EXT-X-PRELOAD-HINT")
_PLAYLIST_TAGS = ("#EXT-X-MEDIA", "#EXT-X-I-FRAME-STREAM-INF")  # their URI= is a playlist

Fetch = Callable[..., bytes]


class Unmasker:
    """Rewrites playlists and serves segments for one stream (no sockets here)."""

    def __init__(self, url: str, headers: dict[str, str], fetch: Fetch = fetch_bytes) -> None:
        self.headers = headers
        self._fetch = fetch
        self._routes: dict[str, tuple[str, str]] = {}  # path -> (kind, upstream url)
        self._lock = threading.Lock()
        self._cache: OrderedDict[str, bytes] = OrderedDict()
        self._routes[ROOT_PATH] = ("playlist", url)
        # One upstream fetch per segment however many times the downloader asks (it
        # times out and retries long before a slow line has delivered a segment), and
        # a stop signal so a cancelled download stops fetching.
        self._inflight: dict[str, Future[bytes]] = {}
        self._stop = threading.Event()
        self._pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix="hls-fetch")

    def stop(self) -> None:
        """End every fetch in progress and refuse new ones."""
        self._stop.set()
        self._pool.shutdown(wait=False, cancel_futures=True)

    def _register(self, kind: str, url: str, ext: str) -> str:
        with self._lock:
            path = f"/{kind[:3]}{len(self._routes):05d}.{ext}"
            self._routes[path] = (kind, url)
        return path

    def rewrite_playlist(self, text: str, base: str) -> str:
        segment_ext = "m4s" if "#EXT-X-MAP" in text else "ts"
        out: list[str] = []
        next_is = "segment"  # a bare URI line after STREAM-INF is a variant playlist
        for raw in text.splitlines():
            line = raw.strip()
            if line.startswith(_UNSUPPORTED) or (
                line.startswith("#EXT-X-MAP") and "BYTERANGE=" in line
            ):
                logger.warning("hls unmask: a byte-range or low-latency playlist was refused")
                raise FetchError(
                    "The segment fix does not support byte-range or low-latency streams."
                )
            if line.startswith("#EXT-X-STREAM-INF"):
                next_is = "playlist"
            if line.startswith("#"):
                # key, init segment, and audio/subtitle rendition URIs
                def swap(m: re.Match[str], line: str = line) -> str:
                    if urlsplit(m.group(1)).scheme not in ("", "http", "https"):
                        return m.group(0)  # data:, skd:// ...: the downloader's business
                    target = urljoin(base, m.group(1))
                    if line.startswith(_PLAYLIST_TAGS):
                        return f'URI="{self._register("playlist", target, "m3u8")}"'
                    return f'URI="{self._register("raw", target, "bin")}"'

                out.append(URI_ATTR.sub(swap, line))
            elif line:
                target = urljoin(base, line)
                if next_is == "playlist":
                    out.append(self._register("playlist", target, "m3u8"))
                    next_is = "segment"
                else:
                    out.append(self._register("segment", target, segment_ext))
            else:
                out.append("")
        return "\n".join(out) + "\n"

    def serve(self, path: str) -> tuple[bytes, str] | None:
        """(body, content type) for a local path, or None when the path is unknown.
        Raises ``FetchError`` when the site cannot be reached."""
        with self._lock:
            route = self._routes.get(path)
        if route is None:
            return None
        kind, url = route
        if kind == "playlist":
            text = self._fetch(
                url,
                self.headers,
                attempts=3,
                total_timeout=30,
                max_bytes=_MAX_PLAYLIST,
                stop=self._stop,
            ).decode("utf-8", "replace")
            return self.rewrite_playlist(text, url).encode(), "application/vnd.apple.mpegurl"
        if kind == "segment":
            return self._segment(path, url), "video/mp2t"
        data = self._fetch(
            url,
            self.headers,
            attempts=3,
            total_timeout=30,
            max_bytes=_MAX_RAW,
            stop=self._stop,
        )
        return data, "application/octet-stream"

    def _segment(self, path: str, url: str) -> bytes:
        with self._lock:
            cached = self._cache.get(path)
            if cached is not None:
                return cached
            future = self._inflight.get(path)
            if future is None:
                try:
                    future = self._pool.submit(self._fetch_segment, path, url)
                except RuntimeError:  # the pool was shut down: the download was stopped
                    raise FetchError("The download was stopped.") from None
                self._inflight[path] = future
                new = True
            else:
                new = False
        if new:  # outside the lock: a finished future runs its callback at once
            future.add_done_callback(lambda _f, p=path: self._forget(p))
        return future.result()

    def _forget(self, path: str) -> None:
        with self._lock:
            self._inflight.pop(path, None)

    def _fetch_segment(self, path: str, url: str) -> bytes:
        # A segment is several MB and the line may be slow: allow it time, but not
        # forever. The downloader retries a fragment itself, so few attempts here.
        data = self._fetch(
            url,
            self.headers,
            attempts=3,
            total_timeout=120,
            timeout=(10, 30),
            max_bytes=_MAX_SEGMENT,
            stop=self._stop,
        )
        try:
            data = data[ts_start(data) :]
        except ValueError:
            pass  # not MPEG-TS (fMP4 or something else): pass it through untouched
        with self._lock:
            self._cache[path] = data
            while len(self._cache) > _CACHE_SEGMENTS:
                self._cache.popitem(last=False)
        return data


def _handler_for(unmasker: Unmasker) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802 - http.server API
            try:
                result = unmasker.serve(self.path)
            except FetchError as exc:
                self.send_error(502, str(exc)[:200])
                return
            except Exception:  # noqa: BLE001 - a bug must not kill the server thread
                logger.exception("hls unmask: unexpected error serving a request")
                self.send_error(500)
                return
            if result is None:
                self.send_error(404)
                return
            body, ctype = result
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_: object) -> None:  # keep the server log quiet
            pass

    return Handler


class _QuietServer(ThreadingHTTPServer):
    """A downloader that gave up or was cancelled closes its socket under a handler
    that is still writing; that is normal here and not worth a traceback."""

    daemon_threads = True

    def handle_error(self, request: object, client_address: object) -> None:
        if isinstance(sys.exc_info()[1], BrokenPipeError | ConnectionResetError):
            return
        super().handle_error(request, client_address)  # type: ignore[arg-type]


class UnmaskServer:
    """A started loopback server for one stream: ``start()`` returns the local playlist
    address, ``stop()`` shuts it down (idempotent)."""

    def __init__(self, url: str, headers: dict[str, str], fetch: Fetch = fetch_bytes) -> None:
        self._unmasker = Unmasker(url, headers, fetch)
        self._server: ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None

    def start(self) -> str:
        server = _QuietServer(("127.0.0.1", 0), _handler_for(self._unmasker))
        self._server = server
        self._thread = threading.Thread(target=server.serve_forever, daemon=True)
        self._thread.start()
        return f"http://127.0.0.1:{server.server_address[1]}{ROOT_PATH}"

    def stop(self) -> None:
        self._unmasker.stop()
        if self._server is not None:
            self._server.shutdown()
            self._server.server_close()
            self._server = None
        if self._thread is not None:
            self._thread.join(timeout=5)
            self._thread = None
