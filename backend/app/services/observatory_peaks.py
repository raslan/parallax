"""Waveform peaks for Observatory audio: ffmpeg decodes to mono 8 kHz s16le on a pipe and the
stream is folded into `buckets` max-abs values, normalised to 0..255 by the file's own maximum.

The decode is never held in memory. The file's length is not needed up front: the fold keeps a
fixed table of `buckets` slots and, whenever the stream outgrows it, merges neighbouring slots
(max) and doubles the samples per slot, so memory is O(buckets + one chunk) for any duration.
At the end the used slots (between buckets/2 and buckets of them) are stretched to exactly
`buckets`. Read-only: the source file is only ever opened by ffmpeg for reading.
"""

import subprocess
import tempfile
import threading
import time
from collections.abc import Callable, Iterable

import numpy as np

SAMPLE_RATE = 8000
CHUNK = 65536  # bytes read per step (32k samples)
START_SPB = 64  # samples per slot before the first merge
DEFAULT_TIMEOUT = 3600.0


class PeaksCancelled(Exception):
    """The job was cancelled mid-decode; nothing is stored."""


class PeaksDecodeError(Exception):
    """ffmpeg could not decode the file (or it holds no audio)."""


def fold_pcm(
    chunks: Iterable[bytes],
    buckets: int = 1024,
    should_cancel: Callable[[], bool] | None = None,
) -> bytes:
    """Fold s16le mono chunks (any split, even mid-sample) into exactly `buckets` bytes."""
    if buckets < 2 or buckets % 2:
        raise ValueError("buckets must be an even number of at least 2")
    peaks = np.zeros(buckets, dtype=np.int32)
    spb = START_SPB
    pos = 0
    carry = b""
    for raw in chunks:
        if should_cancel is not None and should_cancel():
            raise PeaksCancelled()
        raw = carry + raw
        usable = len(raw) - len(raw) % 2
        carry = raw[usable:]
        if not usable:
            continue
        a = np.abs(np.frombuffer(raw[:usable], dtype="<i2").astype(np.int32))
        while a.size:
            if pos >= buckets * spb:  # the table is full: merge pairs, double the span
                half = buckets // 2
                peaks[:half] = np.maximum(peaks[0:buckets:2], peaks[1:buckets:2])
                peaks[half:] = 0
                spb *= 2
                continue
            seg, a = a[: buckets * spb - pos], a[buckets * spb - pos :]
            idx, off = divmod(pos, spb)
            first = seg[: spb - off]
            peaks[idx] = max(peaks[idx], first.max())
            rest = seg[first.size :]
            full = rest.size // spb
            if full:
                folded = rest[: full * spb].reshape(full, spb).max(axis=1)
                peaks[idx + 1 : idx + 1 + full] = np.maximum(
                    peaks[idx + 1 : idx + 1 + full], folded
                )
            tail = rest[full * spb :]
            if tail.size:
                peaks[idx + 1 + full] = max(peaks[idx + 1 + full], tail.max())
            pos += seg.size
    if pos == 0:
        raise PeaksDecodeError("The file has no audio to draw")
    used = -(-pos // spb)
    src = peaks[:used]
    edges = (np.arange(buckets + 1) * used) // buckets
    out = np.empty(buckets, dtype=np.int32)
    for i in range(buckets):
        lo = min(int(edges[i]), used - 1)
        hi = max(int(edges[i + 1]), lo + 1)
        out[i] = src[lo:hi].max()
    top = int(out.max())
    if top == 0:
        return bytes(buckets)
    return ((out * 255 + top // 2) // top).astype(np.uint8).tobytes()


def decode_timeout(duration: float | None) -> float:
    """A generous wall-clock limit: decoding runs far faster than real time, but a NAS may not."""
    if not duration or duration <= 0:
        return DEFAULT_TIMEOUT
    return max(120.0, 60.0 + duration * 0.5)


def compute_peaks(
    path: str,
    buckets: int = 1024,
    should_cancel: Callable[[], bool] | None = None,
    timeout: float | None = None,
) -> bytes:
    """Decode `path` read-only and return its `buckets` peak bytes. Raises `PeaksCancelled` when
    `should_cancel()` turns true (checked between chunks) and `PeaksDecodeError` for a file ffmpeg
    cannot decode or one that outlives `timeout`; ffmpeg is killed in both cases."""
    cmd = [
        "ffmpeg", "-v", "error", "-nostdin", "-i", path,
        "-vn", "-map", "0:a:0", "-ac", "1", "-ar", str(SAMPLE_RATE),
        "-f", "s16le", "pipe:1",
    ]  # fmt: skip
    limit = DEFAULT_TIMEOUT if timeout is None else timeout
    with tempfile.TemporaryFile() as err:
        try:
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=err)
        except OSError as e:
            raise PeaksDecodeError(f"Could not start ffmpeg: {e}") from e
        timed_out = threading.Event()

        def expire() -> None:
            timed_out.set()
            proc.kill()

        timer = threading.Timer(limit, expire)
        timer.start()
        started = time.monotonic()

        def read() -> Iterable[bytes]:
            while True:
                data = proc.stdout.read(CHUNK)
                if not data:
                    return
                yield data

        try:
            out = fold_pcm(read(), buckets, should_cancel)
        except PeaksDecodeError:
            proc.wait()
            if timed_out.is_set():
                raise PeaksDecodeError("Decoding took too long") from None
            err.seek(0)
            detail = err.read()[-300:].decode("utf-8", "replace").strip()
            raise PeaksDecodeError(detail or "No audio could be decoded") from None
        except BaseException:
            proc.kill()  # cancelled or failed mid-stream: stop ffmpeg now
            raise
        finally:
            timer.cancel()
            proc.stdout.close()
            proc.wait()
        if timed_out.is_set():
            raise PeaksDecodeError(f"Decoding took too long ({time.monotonic() - started:.0f}s)")
        if proc.returncode != 0:
            err.seek(0)
            detail = err.read()[-300:].decode("utf-8", "replace").strip()
            raise PeaksDecodeError(detail or f"ffmpeg exited with {proc.returncode}")
        return out
