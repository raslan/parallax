"""HLS helpers for the segment-unmasking proxy (`hls_unmask.py`): finding the real
MPEG-TS data inside a segment, and one bounded HTTP fetch. Nothing here touches the
database.
"""

import socket
import threading
import time
from urllib.parse import urlsplit

import requests

TS_PACKET = 188
SYNC_BYTE = 0x47
SYNC_CHECKS = 5  # consecutive packets that must start with the sync byte

USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/130.0.0.0 Safari/537.36"
)

_READ_CHUNK = 16384

# A refusal will not change on retry; anything else (timeouts, 5xx, resets) might.
_NO_RETRY_STATUS = {400, 401, 403, 404, 410}


class FetchError(Exception):
    """A fetch failed after its retries. The message is safe to show a user."""


def ts_start(data: bytes) -> int:
    """Offset of the first real MPEG-TS packet: a sync byte repeated every 188 bytes.

    Some sites put junk (e.g. a fake PNG header) in front of each segment's TS
    data. Raises ``ValueError`` when the data holds no MPEG-TS at all (fMP4,
    encrypted, or not a video).
    """
    pos = data.find(bytes([SYNC_BYTE]))
    while pos != -1:
        if all(
            pos + TS_PACKET * k < len(data) and data[pos + TS_PACKET * k] == SYNC_BYTE
            for k in range(1, SYNC_CHECKS + 1)
        ):
            return pos
        pos = data.find(bytes([SYNC_BYTE]), pos + 1)
    raise ValueError("no MPEG-TS packets found")


def _too_large(max_bytes: int) -> FetchError:
    megabytes = max(1, max_bytes // (1024 * 1024))
    return FetchError(f"The site sent more than {megabytes} MB for one file.")


def _get_once(
    url: str,
    headers: dict[str, str],
    timeout: tuple[float, float],
    abandoned: threading.Event,
    live: dict[str, object],
    max_bytes: int | None = None,
) -> bytes:
    """One GET. Stops reading as soon as ``abandoned`` is set (the caller gave up).

    The open response is put in ``live`` so the caller can cut the connection. A body
    over ``max_bytes`` raises ``FetchError`` (never retried), so a broken or hostile
    server cannot fill memory.
    """
    with requests.get(url, headers=headers, timeout=timeout, stream=True) as resp:
        live["resp"] = resp
        if resp.status_code in _NO_RETRY_STATUS:
            raise FetchError(f"The site refused the request (HTTP {resp.status_code}).")
        resp.raise_for_status()
        declared = getattr(resp, "headers", {}).get("Content-Length", "")
        if max_bytes is not None and declared.isdigit() and int(declared) > max_bytes:
            raise _too_large(max_bytes)
        chunks: list[bytes] = []
        size = 0
        for chunk in resp.iter_content(_READ_CHUNK):
            if abandoned.is_set():
                raise FetchError("The site took too long to answer.")
            size += len(chunk)
            if max_bytes is not None and size > max_bytes:
                raise _too_large(max_bytes)
            chunks.append(chunk)
        return b"".join(chunks)


def _cut_connection(live: dict[str, object]) -> None:
    """Shut down the socket of a response another thread is stuck reading, so that
    thread's read returns at once. Best effort: it reaches into urllib3's response
    object, and a failure only means the worker ends when the server does."""
    raw = getattr(live.get("resp"), "raw", None)
    for find in (
        lambda: raw._fp.fp.raw._sock,  # urllib3 2.x: the socket sits under the file object
        lambda: raw._connection.sock,  # older layouts
    ):
        try:
            find().shutdown(socket.SHUT_RDWR)
            return
        except Exception:  # noqa: BLE001 - try the next layout
            continue


def fetch_bytes(
    url: str,
    headers: dict[str, str] | None = None,
    *,
    attempts: int = 2,
    timeout: tuple[float, float] = (5, 15),
    total_timeout: float = 20.0,
    max_bytes: int | None = None,
    stop: threading.Event | None = None,
) -> bytes:
    """GET ``url`` (http/https only) and return the body.

    Every attempt is bounded by ``total_timeout`` seconds **overall**. ``timeout``
    only limits each single wait, which a server that keeps sending a byte now and
    then never trips, so on its own it can hang a download for good. Transient
    failures are retried with a capped backoff; a refusal (403, 404...) or a body
    over ``max_bytes`` fails at once. Setting ``stop`` ends the fetch promptly,
    mid-read or mid-backoff. Raises ``FetchError``.
    """
    if urlsplit(url).scheme not in ("http", "https"):
        raise FetchError("Only http and https addresses can be fetched.")
    merged = {"User-Agent": USER_AGENT, **(headers or {})}
    last = "no attempt made"
    for attempt in range(attempts):
        if stop is not None and stop.is_set():
            raise FetchError("The download was stopped.")
        outcome: dict[str, object] = {}
        live: dict[str, object] = {}
        abandoned = threading.Event()

        def work(
            outcome: dict[str, object] = outcome,
            live: dict[str, object] = live,
            abandoned: threading.Event = abandoned,
        ):
            try:
                outcome["data"] = _get_once(url, merged, timeout, abandoned, live, max_bytes)
            except BaseException as exc:  # noqa: BLE001 - handed to the waiting thread
                outcome["error"] = exc

        worker = threading.Thread(target=work, daemon=True)
        worker.start()
        deadline = time.monotonic() + total_timeout
        while worker.is_alive() and time.monotonic() < deadline:
            worker.join(0.2)
            if stop is not None and stop.is_set():
                abandoned.set()
                _cut_connection(live)
                raise FetchError("The download was stopped.")
        if worker.is_alive():
            abandoned.set()
            _cut_connection(live)  # the stuck read returns and the worker ends
            last = "The site took too long to answer."
        elif isinstance(outcome.get("error"), FetchError):
            raise outcome["error"]  # type: ignore[misc]
        elif isinstance(outcome.get("error"), requests.RequestException | OSError):
            exc = outcome["error"]
            last = str(exc).splitlines()[0][:200] if str(exc) else type(exc).__name__
        elif "error" in outcome:
            raise outcome["error"]  # type: ignore[misc]  # a bug: do not hide it
        else:
            return outcome["data"]  # type: ignore[return-value]
        if attempt + 1 < attempts:
            delay = min(2**attempt, 30)
            if stop is not None:
                if stop.wait(delay):
                    raise FetchError("The download was stopped.")
            else:
                time.sleep(delay)
    raise FetchError(f"Could not fetch the address: {last}")
