"""hls_common: the real-TS-start finder and the bounded fetch."""

import socket
import threading
import time

import pytest

from app.services import hls_common
from app.services.hls_common import FetchError, fetch_bytes, ts_start

PACKET = bytes([0x47]) + bytes(187)


def ts(packets: int = 20) -> bytes:
    return PACKET * packets


def test_ts_start_clean_data_is_zero():
    assert ts_start(ts()) == 0


def test_ts_start_skips_a_fake_header():
    header = b"\x89PNG\r\n\x1a\n" + bytes(62)
    assert len(header) == 70
    assert ts_start(header + ts()) == 70


def test_ts_start_ignores_a_stray_sync_byte_inside_the_junk():
    # 0x47 inside the prefix must not be mistaken for the start: it is not
    # repeated every 188 bytes.
    junk = b"\x47abc" + bytes(40)
    assert ts_start(junk + ts()) == len(junk)


def test_ts_start_raises_when_there_is_no_mpegts():
    with pytest.raises(ValueError):
        ts_start(b"\x00\x00\x00\x18ftypmp42" + bytes(2000))


def test_ts_start_needs_several_packets_not_one():
    with pytest.raises(ValueError):
        ts_start(PACKET)


def test_fetch_rejects_non_http_schemes():
    with pytest.raises(FetchError):
        fetch_bytes("file:///etc/passwd")
    with pytest.raises(FetchError):
        fetch_bytes("javascript:alert(1)")


class _Resp:
    def __init__(self, status=200, body=b"x" * 1000):
        self.status_code = status
        self._body = body

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def raise_for_status(self):
        if self.status_code >= 400:
            raise hls_common.requests.HTTPError(f"{self.status_code}")

    def iter_content(self, chunk_size=None):
        size = chunk_size or 65536
        for i in range(0, len(self._body), size):
            yield self._body[i : i + size]


def test_fetch_refusal_is_not_retried(monkeypatch):
    calls = []
    monkeypatch.setattr(
        hls_common.requests, "get", lambda *a, **k: calls.append(1) or _Resp(status=403)
    )
    with pytest.raises(FetchError, match="403"):
        fetch_bytes("https://h.example/x", attempts=5)
    assert len(calls) == 1


def test_fetch_retries_a_server_error_then_succeeds(monkeypatch):
    responses = iter([_Resp(status=503), _Resp(body=b"ok")])
    monkeypatch.setattr(hls_common.requests, "get", lambda *a, **k: next(responses))
    monkeypatch.setattr(hls_common.time, "sleep", lambda s: None)
    assert fetch_bytes("https://h.example/x", attempts=3) == b"ok"


def test_fetch_total_timeout_does_not_cut_a_normal_response(monkeypatch):
    monkeypatch.setattr(hls_common.requests, "get", lambda *a, **k: _Resp(body=b"fine"))
    assert fetch_bytes("https://h.example/x", total_timeout=5) == b"fine"


def _trickle_server():
    """A loopback server that sends one byte every 0.2 s forever: every read
    succeeds, so a per-read timeout never fires."""
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    sock.listen(1)
    closed_by_client = threading.Event()

    def serve():
        conn, _ = sock.accept()
        conn.recv(4096)
        conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n")
        while True:
            try:
                conn.sendall(b"x")
                time.sleep(0.2)
            except OSError:
                closed_by_client.set()
                return

    threading.Thread(target=serve, daemon=True).start()
    return sock, closed_by_client


def test_fetch_gives_up_on_a_server_that_never_finishes():
    sock, _closed = _trickle_server()
    started = time.monotonic()
    with pytest.raises(FetchError, match="too long"):
        fetch_bytes(f"http://127.0.0.1:{sock.getsockname()[1]}/", attempts=1, total_timeout=1.0)
    assert time.monotonic() - started < 5
    sock.close()


def test_a_timed_out_fetch_does_not_leave_its_connection_open():
    sock, closed_by_client = _trickle_server()
    with pytest.raises(FetchError):
        fetch_bytes(f"http://127.0.0.1:{sock.getsockname()[1]}/", attempts=1, total_timeout=1.0)
    # the server keeps sending a byte every 0.2 s; once our side is shut down its
    # next send fails and its thread ends
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline and not closed_by_client.is_set():
        time.sleep(0.05)
    assert closed_by_client.is_set()
    sock.close()


def test_fetch_returns_a_whole_large_body_over_a_real_connection():
    body = b"v" * 300_000
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    sock.listen(1)

    def serve():
        conn, _ = sock.accept()
        conn.recv(4096)
        head = f"HTTP/1.1 200 OK\r\nContent-Length: {len(body)}\r\n\r\n".encode()
        conn.sendall(head + body)
        conn.close()

    threading.Thread(target=serve, daemon=True).start()
    assert fetch_bytes(f"http://127.0.0.1:{sock.getsockname()[1]}/", attempts=1) == body
    sock.close()


def test_a_body_over_the_cap_is_refused_and_not_retried(monkeypatch):
    calls = []
    monkeypatch.setattr(
        hls_common.requests,
        "get",
        lambda *a, **k: calls.append(1) or _Resp(body=b"x" * 5000),
    )
    with pytest.raises(FetchError, match="more than"):
        fetch_bytes("https://h.example/x", attempts=3, max_bytes=1000)
    assert len(calls) == 1


def test_a_declared_length_over_the_cap_is_refused_before_reading(monkeypatch):
    class Declared(_Resp):
        headers = {"Content-Length": "999999"}

        def iter_content(self, chunk_size=None):
            raise AssertionError("the body must not be read")

    monkeypatch.setattr(hls_common.requests, "get", lambda *a, **k: Declared())
    with pytest.raises(FetchError, match="more than"):
        fetch_bytes("https://h.example/x", max_bytes=1000)


def test_a_body_within_the_cap_is_returned(monkeypatch):
    monkeypatch.setattr(hls_common.requests, "get", lambda *a, **k: _Resp(body=b"x" * 900))
    assert fetch_bytes("https://h.example/x", max_bytes=1000) == b"x" * 900


def test_stop_ends_a_fetch_that_is_still_reading():
    sock, closed_by_client = _trickle_server()
    stop = threading.Event()
    threading.Timer(0.4, stop.set).start()
    started = time.monotonic()
    with pytest.raises(FetchError, match="stopped"):
        fetch_bytes(
            f"http://127.0.0.1:{sock.getsockname()[1]}/",
            attempts=3,
            total_timeout=30,
            stop=stop,
        )
    assert time.monotonic() - started < 3
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline and not closed_by_client.is_set():
        time.sleep(0.05)
    assert closed_by_client.is_set()  # the connection was cut, not left to finish
    sock.close()


def test_stop_ends_the_wait_between_attempts(monkeypatch):
    calls = []
    monkeypatch.setattr(
        hls_common.requests, "get", lambda *a, **k: calls.append(1) or _Resp(status=503)
    )
    stop = threading.Event()
    threading.Timer(0.3, stop.set).start()
    started = time.monotonic()
    with pytest.raises(FetchError, match="stopped"):
        fetch_bytes("https://h.example/x", attempts=5, stop=stop)
    assert time.monotonic() - started < 0.9  # the first backoff alone is 1 s
    assert len(calls) == 1


def test_a_stop_that_is_already_set_makes_no_request(monkeypatch):
    calls = []
    monkeypatch.setattr(hls_common.requests, "get", lambda *a, **k: calls.append(1) or _Resp())
    stop = threading.Event()
    stop.set()
    with pytest.raises(FetchError, match="stopped"):
        fetch_bytes("https://h.example/x", stop=stop)
    assert calls == []
