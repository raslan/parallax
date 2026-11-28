"""Waveform peaks for Observatory audio: ffmpeg decodes to mono 1 kHz f32le on a pipe and the
stream is folded into `buckets` max-abs values, normalised to 0..255 by the file's own maximum.

1 kHz is more than enough resolution for 1024 buckets and a quarter of the pipe traffic an 8 kHz
s16le decode carries. Two folding paths:

- A known duration (the catalogue's `obs_entry.duration`) fixes the samples per bucket up front,
  so the stream is folded as it arrives and memory is O(buckets + one chunk).
- An unknown or non-positive duration buffers the whole stream and buckets it evenly afterwards.

Chunk boundaries may split a float anywhere, so leftover bytes are carried into the next chunk.
Read-only: the source file is only ever opened by ffmpeg for reading.
"""

import subprocess
import tempfile
import threading
import time
from collections.abc import Callable, Iterable

import numpy as np

SAMPLE_RATE = 1000  # mono samples per second decoded
CHUNK = 65536  # bytes read per step (16k float samples)
DEFAULT_TIMEOUT = 3600.0


class PeaksCancelled(Exception):
    """The job was cancelled mid-decode; nothing is stored."""


class PeaksDecodeError(Exception):
    """ffmpeg could not decode the file (or it holds no audio)."""


def _normalise(peaks: np.ndarray) -> bytes:
    """Scale the per-bucket max-abs values so the file's loudest bucket is 255; silence is zero."""
    top = float(peaks.max()) if peaks.size else 0.0
    if top <= 0.0:
        return bytes(peaks.size)
    scaled = np.clip(np.rint(peaks * (255.0 / top)), 0, 255).astype(np.uint8)
    return scaled.tobytes()


def _fold_streaming(
    chunks: Iterable[bytes],
    buckets: int,
    samples_per_bucket: float,
    should_cancel: Callable[[], bool] | None,
) -> bytes:
    """Fold float32 mono chunks into `buckets` values with a bucket span known up front."""
    peaks = np.zeros(buckets, dtype=np.float32)
    idx = 0
    carry = b""
    for raw in chunks:
        if should_cancel is not None and should_cancel():
            raise PeaksCancelled()
        if carry:
            raw = carry + raw
        usable = len(raw) - len(raw) % 4
        carry = raw[usable:]
        if not usable:
            continue
        a = np.abs(np.frombuffer(raw[:usable], dtype="<f4"))
        positions = np.arange(idx, idx + a.size, dtype=np.float64)
        which = np.minimum(buckets - 1, (positions / samples_per_bucket).astype(np.int64))
        np.maximum.at(peaks, which, a)
        idx += a.size
    if idx == 0:
        raise PeaksDecodeError("The file has no audio to draw")
    return _normalise(peaks)


def _fold_buffered(
    chunks: Iterable[bytes],
    buckets: int,
    should_cancel: Callable[[], bool] | None,
) -> bytes:
    """Buffer the whole float32 stream (duration unknown), then bucket it evenly."""
    parts: list[bytes] = []
    for raw in chunks:
        if should_cancel is not None and should_cancel():
            raise PeaksCancelled()
        parts.append(raw)
    data = b"".join(parts)
    usable = len(data) - len(data) % 4
    if usable == 0:
        raise PeaksDecodeError("The file has no audio to draw")
    a = np.abs(np.frombuffer(data[:usable], dtype="<f4"))
    total = a.size
    positions = np.arange(total, dtype=np.float64)
    which = np.minimum(buckets - 1, (positions / (total / buckets)).astype(np.int64))
    peaks = np.zeros(buckets, dtype=np.float32)
    np.maximum.at(peaks, which, a)
    return _normalise(peaks)


def fold_f32(
    chunks: Iterable[bytes],
    buckets: int = 1024,
    should_cancel: Callable[[], bool] | None = None,
    samples_per_bucket: float | None = None,
) -> bytes:
    """Fold f32le mono chunks (any split, even mid-float) into exactly `buckets` bytes.

    `samples_per_bucket` comes from a known duration and keeps memory O(buckets + one chunk);
    leaving it out buffers the stream and buckets it evenly, for an unknown duration.
    """
    if buckets < 2:
        raise ValueError("buckets must be at least 2")
    if samples_per_bucket is not None and samples_per_bucket > 0:
        return _fold_streaming(chunks, buckets, samples_per_bucket, should_cancel)
    return _fold_buffered(chunks, buckets, should_cancel)


def decode_timeout(duration: float | None) -> float:
    """A generous per-file wall-clock limit: decoding runs far faster than real time, but a NAS
    may not, and four timeout-sized decodes are all one folder batch can stall on."""
    if not duration or duration <= 0:
        return DEFAULT_TIMEOUT
    return max(120.0, 60.0 + duration * 0.5)


def compute_peaks(
    path: str,
    buckets: int = 1024,
    should_cancel: Callable[[], bool] | None = None,
    timeout: float | None = None,
    duration: float | None = None,
) -> bytes:
    """Decode `path` read-only and return its `buckets` peak bytes.

    With a positive `duration` (the catalogue's metadata) the fold streams in O(buckets) memory;
    otherwise the stream is buffered. Raises `PeaksCancelled` when `should_cancel()` turns true
    (checked between chunks) and `PeaksDecodeError` for a file ffmpeg cannot decode or one that
    outlives `timeout`; ffmpeg is killed in both cases.
    """
    cmd = [
        "ffmpeg", "-v", "error", "-nostdin", "-i", path,
        "-vn", "-map", "0:a:0", "-ac", "1", "-ar", str(SAMPLE_RATE),
        "-f", "f32le", "pipe:1",
    ]  # fmt: skip
    limit = DEFAULT_TIMEOUT if timeout is None else timeout
    spb = duration * SAMPLE_RATE / buckets if duration is not None and duration > 0 else None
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
            out = fold_f32(read(), buckets, should_cancel, spb)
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
