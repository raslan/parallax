"""hls_unmask: playlist rewriting, segment cleaning, and a real loopback round trip.
The upstream site is a dict; nothing here touches the network."""

import contextlib
import threading

import pytest
import requests

from app.services.hls_common import FetchError
from app.services.hls_unmask import ROOT_PATH, Unmasker, UnmaskServer

PACKET = bytes([0x47]) + bytes(187)
CLEAN = PACKET * 20
HEADER = b"\x89PNG\r\n\x1a\n" + bytes(62)  # 70 junk bytes

MEDIA = (
    "#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXT-X-PLAYLIST-TYPE:VOD\n"
    "#EXTINF:10,\nhttps://cdn.example/a/one.image?sig=1\n"
    "#EXTINF:10,\nhttps://cdn.example/a/two.image?sig=2\n#EXT-X-ENDLIST\n"
)


class Upstream:
    """A fake site: url -> bytes, recording every request's headers."""

    def __init__(self, files: dict[str, bytes]):
        self.files = files
        self.requests: list[tuple[str, dict[str, str]]] = []

    def __call__(self, url, headers=None, **_kw):
        self.requests.append((url, dict(headers or {})))
        if url not in self.files:
            raise FetchError("The site refused the request (HTTP 404).")
        return self.files[url]


@contextlib.contextmanager
def running(url, upstream):
    """A started loopback server for a test, stopped afterwards."""
    server = UnmaskServer(url, {}, upstream)
    local = server.start()
    try:
        yield local
    finally:
        server.stop()


def seg_paths(playlist: bytes) -> list[str]:
    return [ln for ln in playlist.decode().splitlines() if ln.startswith("/seg")]


def make(files, headers=None):
    up = Upstream(files)
    return Unmasker("https://site.example/p/index.m3u8", headers or {}, up), up


def test_playlist_segments_become_local_ts_urls():
    unmasker, _ = make({"https://site.example/p/index.m3u8": MEDIA.encode()})
    body, ctype = unmasker.serve(ROOT_PATH)
    lines = body.decode().splitlines()
    segs = [ln for ln in lines if ln and not ln.startswith("#")]
    assert ctype == "application/vnd.apple.mpegurl"
    assert len(segs) == 2
    assert all(s.startswith("/seg") and s.endswith(".ts") for s in segs)
    assert "image" not in body.decode()
    assert "#EXT-X-ENDLIST" in lines


def test_segment_is_cut_at_the_first_real_ts_packet():
    unmasker, _ = make(
        {
            "https://site.example/p/index.m3u8": MEDIA.encode(),
            "https://cdn.example/a/one.image?sig=1": HEADER + CLEAN,
        }
    )
    first = seg_paths(unmasker.serve(ROOT_PATH)[0])[0]
    body, ctype = unmasker.serve(first)
    assert body == CLEAN
    assert ctype == "video/mp2t"


def test_a_clean_or_non_ts_segment_passes_through_unchanged():
    fmp4 = b"\x00\x00\x00\x18ftypmp42" + bytes(2000)
    unmasker, _ = make(
        {
            "https://site.example/p/index.m3u8": MEDIA.encode(),
            "https://cdn.example/a/one.image?sig=1": CLEAN,
            "https://cdn.example/a/two.image?sig=2": fmp4,
        }
    )
    lines = unmasker.serve(ROOT_PATH)[0].decode().splitlines()
    first, second = (ln for ln in lines if ln.startswith("/seg"))
    assert unmasker.serve(first)[0] == CLEAN
    assert unmasker.serve(second)[0] == fmp4


def test_master_playlist_variants_audio_and_keys_are_routed_through():
    master = (
        "#EXTM3U\n"
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="en",URI="audio/en.m3u8"\n'
        '#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=1280x720,AUDIO="a"\nv720.m3u8\n'
    )
    variant = (
        '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k.bin"\n#EXT-X-MAP:URI="init.mp4"\n'
        "#EXTINF:10,\ns1.m4s\n#EXT-X-ENDLIST\n"
    )
    unmasker, up = make(
        {
            "https://site.example/p/index.m3u8": master.encode(),
            "https://site.example/p/v720.m3u8": variant.encode(),
            "https://site.example/p/audio/en.m3u8": b"#EXTM3U\n#EXTINF:10,\na1.aac\n",
            "https://site.example/p/k.bin": b"KEYBYTES",
            "https://site.example/p/init.mp4": b"INIT",
        }
    )
    top = unmasker.serve(ROOT_PATH)[0].decode()
    assert 'URI="/pla' in top  # the audio rendition goes through the server
    variant_path = next(ln for ln in top.splitlines() if ln.startswith("/pla"))
    audio_path = top.split('URI="')[1].split('"')[0]
    rewritten = unmasker.serve(variant_path)[0].decode()
    # fMP4 stays fMP4: segments end in .m4s, key and init are passed through
    assert ".m4s" in rewritten and ".ts" not in rewritten
    key_path = rewritten.split('URI="')[1].split('"')[0]
    init_path = rewritten.split('URI="')[2].split('"')[0]
    assert unmasker.serve(key_path)[0] == b"KEYBYTES"
    assert unmasker.serve(init_path)[0] == b"INIT"
    assert b"#EXTINF" in unmasker.serve(audio_path)[0]
    assert up.requests  # everything above went through the fake upstream


def test_unknown_paths_are_not_served():
    unmasker, _ = make({"https://site.example/p/index.m3u8": MEDIA.encode()})
    assert unmasker.serve("/etc/passwd") is None
    assert unmasker.serve("/seg99999.ts") is None


def test_the_configured_headers_are_sent_upstream():
    unmasker, up = make(
        {"https://site.example/p/index.m3u8": MEDIA.encode()},
        {"Referer": "https://embed.example/e/1"},
    )
    unmasker.serve(ROOT_PATH)
    assert up.requests[0][1] == {"Referer": "https://embed.example/e/1"}


def test_a_segment_is_fetched_once_even_if_asked_for_twice():
    unmasker, up = make(
        {
            "https://site.example/p/index.m3u8": MEDIA.encode(),
            "https://cdn.example/a/one.image?sig=1": HEADER + CLEAN,
        }
    )
    first = seg_paths(unmasker.serve(ROOT_PATH)[0])[0]
    unmasker.serve(first)
    unmasker.serve(first)
    assert [u for u, _ in up.requests].count("https://cdn.example/a/one.image?sig=1") == 1


def test_server_round_trip_on_loopback():
    up = Upstream(
        {
            "https://site.example/p/index.m3u8": MEDIA.encode(),
            "https://cdn.example/a/one.image?sig=1": HEADER + CLEAN,
        }
    )
    with running("https://site.example/p/index.m3u8", up) as local:
        assert local.startswith("http://127.0.0.1:") and local.endswith("/index.m3u8")
        playlist = requests.get(local, timeout=5)
        assert playlist.status_code == 200
        seg_line = [ln for ln in playlist.text.splitlines() if ln.startswith("/seg")][0]
        seg = requests.get(local.rsplit("/", 1)[0] + seg_line, timeout=5)
        assert seg.content == CLEAN
        assert seg.headers["Content-Type"] == "video/mp2t"
        # an upstream failure is a 502, an unknown path a 404
        bad = requests.get(local.rsplit("/", 1)[0] + "/seg00002.ts", timeout=5)
        assert bad.status_code == 502
        assert requests.get(local.rsplit("/", 1)[0] + "/nope", timeout=5).status_code == 404


def test_server_stops_and_frees_its_port():
    up = Upstream({"https://site.example/p/index.m3u8": MEDIA.encode()})
    server = UnmaskServer("https://site.example/p/index.m3u8", {}, up)
    local = server.start()
    assert requests.get(local, timeout=5).status_code == 200
    server.stop()
    with pytest.raises(requests.ConnectionError):
        requests.get(local, timeout=2)
    server.stop()  # stopping twice is harmless


SEGMENT_URL = "https://cdn.example/a/one.image?sig=1"


def one_segment_unmasker(fetch):
    return Unmasker("https://site.example/p/index.m3u8", {}, fetch)


def test_simultaneous_requests_for_one_slow_segment_share_one_upstream_fetch():
    started, release = threading.Event(), threading.Event()
    calls = []

    def slow_fetch(url, headers=None, **_kw):
        if url.endswith("index.m3u8"):
            return MEDIA.encode()
        calls.append(url)
        started.set()
        release.wait(5)
        return HEADER + CLEAN

    unmasker = one_segment_unmasker(slow_fetch)
    path = seg_paths(unmasker.serve(ROOT_PATH)[0])[0]
    results: list[bytes] = []

    def ask():
        results.append(unmasker.serve(path)[0])

    first = threading.Thread(target=ask)
    first.start()
    assert started.wait(5)
    second = threading.Thread(target=ask)  # the downloader timed out and asked again
    second.start()
    release.set()
    first.join(5)
    second.join(5)
    assert results == [CLEAN, CLEAN]
    assert len(calls) == 1
    unmasker.stop()


def test_a_failed_segment_fetch_is_not_remembered():
    attempts = []

    def flaky(url, headers=None, **_kw):
        if url.endswith("index.m3u8"):
            return MEDIA.encode()
        attempts.append(url)
        if len(attempts) == 1:
            raise FetchError("The site took too long to answer.")
        return HEADER + CLEAN

    unmasker = one_segment_unmasker(flaky)
    path = seg_paths(unmasker.serve(ROOT_PATH)[0])[0]
    with pytest.raises(FetchError):
        unmasker.serve(path)
    assert unmasker.serve(path)[0] == CLEAN  # the downloader's retry fetches again
    unmasker.stop()


def test_stopping_the_unmasker_ends_a_segment_fetch_in_progress():
    started = threading.Event()

    def stoppable(url, headers=None, stop=None, **_kw):
        if url.endswith("index.m3u8"):
            return MEDIA.encode()
        started.set()
        if stop is not None and stop.wait(5):
            raise FetchError("The download was stopped.")
        return HEADER + CLEAN

    unmasker = one_segment_unmasker(stoppable)
    path = seg_paths(unmasker.serve(ROOT_PATH)[0])[0]
    outcome: list[object] = []

    def ask():
        try:
            outcome.append(unmasker.serve(path))
        except FetchError as exc:
            outcome.append(exc)

    thread = threading.Thread(target=ask)
    thread.start()
    assert started.wait(5)
    unmasker.stop()
    thread.join(5)
    assert not thread.is_alive()
    assert isinstance(outcome[0], FetchError)
    with pytest.raises(FetchError, match="stopped"):  # and it takes no new work
        unmasker.serve(path)


def test_fetches_carry_the_size_caps_and_the_stop_signal():
    seen: dict[str, dict] = {}

    def recording(url, headers=None, **kw):
        seen[url] = kw
        return MEDIA.encode() if url.endswith("index.m3u8") else HEADER + CLEAN

    unmasker = one_segment_unmasker(recording)
    path = seg_paths(unmasker.serve(ROOT_PATH)[0])[0]
    unmasker.serve(path)
    playlist_kw = seen["https://site.example/p/index.m3u8"]
    segment_kw = seen[SEGMENT_URL]
    assert playlist_kw["max_bytes"] == 2 * 1024 * 1024
    assert segment_kw["max_bytes"] == 64 * 1024 * 1024
    assert playlist_kw["stop"] is segment_kw["stop"] and not playlist_kw["stop"].is_set()
    unmasker.stop()


@pytest.mark.parametrize(
    "tag",
    [
        "#EXT-X-BYTERANGE:1000@0",
        '#EXT-X-MAP:URI="init.mp4",BYTERANGE="720@0"',
        "#EXT-X-PART-INF:PART-TARGET=0.5",
        '#EXT-X-PRELOAD-HINT:TYPE=PART,URI="next.part"',
    ],
)
def test_playlists_the_fix_would_break_are_refused_with_a_reason(tag):
    text = f"#EXTM3U\n#EXT-X-TARGETDURATION:10\n{tag}\n#EXTINF:10,\nhttps://cdn.example/a.image\n"
    unmasker, _ = make({"https://site.example/p/index.m3u8": text.encode()})
    with pytest.raises(FetchError, match="byte-range or low-latency"):
        unmasker.serve(ROOT_PATH)


def test_a_refused_playlist_is_a_502_with_the_reason_over_the_wire():
    text = "#EXTM3U\n#EXT-X-BYTERANGE:1000@0\n#EXTINF:10,\nhttps://cdn.example/a.image\n"
    up = Upstream({"https://site.example/p/index.m3u8": text.encode()})
    with running("https://site.example/p/index.m3u8", up) as local:
        resp = requests.get(local, timeout=5)
    assert resp.status_code == 502
    assert "byte-range or low-latency" in resp.reason


def test_key_uris_that_are_not_http_are_left_for_the_downloader():
    text = (
        "#EXTM3U\n"
        '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://key-id"\n'
        '#EXT-X-SESSION-KEY:METHOD=AES-128,URI="data:text/plain;base64,AAAA"\n'
        "#EXTINF:10,\nhttps://cdn.example/a.image\n"
    )
    unmasker, _ = make({"https://site.example/p/index.m3u8": text.encode()})
    body = unmasker.serve(ROOT_PATH)[0].decode()
    assert 'URI="skd://key-id"' in body
    assert 'URI="data:text/plain;base64,AAAA"' in body


def test_an_iframe_playlist_is_routed_as_a_playlist_not_a_raw_file():
    text = (
        '#EXTM3U\n#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=1000,URI="iframes.m3u8"\n'
        "#EXT-X-STREAM-INF:BANDWIDTH=5000\nhi.m3u8\n"
    )
    iframes = "#EXTM3U\n#EXTINF:10,\nhttps://cdn.example/a.image\n"
    unmasker, _ = make(
        {
            "https://site.example/p/index.m3u8": text.encode(),
            "https://site.example/p/iframes.m3u8": iframes.encode(),
        }
    )
    body = unmasker.serve(ROOT_PATH)[0].decode()
    uri = body.split('URI="')[1].split('"')[0]
    assert uri.endswith(".m3u8")
    rewritten = unmasker.serve(uri)[0].decode()  # served as a rewritten playlist
    assert "image" not in rewritten
