import json
import subprocess

import pytest

from app.services import show_listing, ytdlp


def _done(data, code=0):
    return subprocess.CompletedProcess([], code, stdout=json.dumps(data), stderr="")


def _fake(monkeypatch, routes):
    """routes: substring of the url -> payload (dict) or (stdout, code). Records every url run."""
    seen = []

    def run(args, timeout):
        url = args[-1]
        seen.append(url)
        for part, payload in routes.items():
            if part in url:
                if isinstance(payload, tuple):
                    return subprocess.CompletedProcess([], payload[1], stdout="", stderr=payload[0])
                return _done(payload)
        return subprocess.CompletedProcess([], 1, stdout="", stderr="ERROR: not found")

    monkeypatch.setattr(ytdlp, "run", run)
    return seen


CHANNEL = "https://www.youtube.com/@alpha"
CHANNEL_DUMP = {
    "_type": "playlist",
    "id": "UC1",
    "title": "Alpha - Videos",
    "channel": "Alpha",
    "channel_url": "https://www.youtube.com/channel/UC1",
    "webpage_url": CHANNEL + "/videos",
    "webpage_url_basename": "videos",
    "extractor_key": "YoutubeTab",
    "entries": [],
}
PLAYLISTS_DUMP = {
    "_type": "playlist",
    "entries": [
        {"id": "PL1", "title": "Part One", "url": "https://www.youtube.com/playlist?list=PL1"},
        {"id": "PL2", "title": "Part Two", "url": "https://www.youtube.com/playlist?list=PL2"},
        None,
    ],
}


def test_probe_channel_returns_playlists(monkeypatch):
    _fake(monkeypatch, {"/playlists": PLAYLISTS_DUMP, "@alpha": CHANNEL_DUMP})
    probe = show_listing.probe_url(CHANNEL)
    assert (probe.kind, probe.id, probe.title) == ("channel", "UC1", "Alpha")
    assert [(p.id, p.title) for p in probe.playlists] == [("PL1", "Part One"), ("PL2", "Part Two")]
    assert probe.supports_sections is True


def test_probe_playlist(monkeypatch):
    dump = {
        "_type": "playlist",
        "id": "PL9",
        "title": "Mixed bag",
        "webpage_url_basename": "playlist",
        "extractor_key": "YoutubeTab",
        "entries": [{"id": "v1"}],
    }
    _fake(monkeypatch, {"list=PL9": dump})
    probe = show_listing.probe_url("https://www.youtube.com/playlist?list=PL9")
    assert (probe.kind, probe.title, probe.playlists) == ("playlist", "Mixed bag", [])


VIDEO_DUMP = {
    "_type": "video",
    "id": "v1",
    "title": "One",
    "duration": 42,
    "uploader": "Alpha",
    "thumbnail": "https://img.example/v1.jpg",
    "webpage_url": "https://www.youtube.com/watch?v=v1",
    "extractor_key": "Youtube",
}


def test_probe_single_video_returns_a_video(monkeypatch):
    _fake(monkeypatch, {"watch": VIDEO_DUMP})
    probe = show_listing.probe_url("https://www.youtube.com/watch?v=v1")
    assert (probe.kind, probe.id, probe.title) == ("video", "v1", "One")
    assert probe.playlists == [] and probe.supports_sections is False


@pytest.mark.parametrize("availability", ["private", "needs_auth", "subscriber_only"])
def test_probe_of_a_video_that_cannot_be_had_is_refused(monkeypatch, availability):
    _fake(monkeypatch, {"watch": {**VIDEO_DUMP, "availability": availability}})
    with pytest.raises(show_listing.ListingError, match="cannot be added"):
        show_listing.probe_url("https://www.youtube.com/watch?v=v1")


def test_a_video_link_lists_as_one_entry(monkeypatch):
    _fake(monkeypatch, {"watch": VIDEO_DUMP})
    got = show_listing.list_entries("https://www.youtube.com/watch?v=v1", shorts=True, live=True)
    assert len(got) == 1
    e = got[0]
    assert (e.video_id, e.title, e.duration, e.uploader, e.section) == (
        "v1",
        "One",
        42,
        "Alpha",
        "videos",
    )
    assert e.url == "https://www.youtube.com/watch?v=v1"
    assert e.thumbnail == "https://img.example/v1.jpg"


def test_an_unreadable_video_link_raises_when_listed(monkeypatch):
    _fake(monkeypatch, {"watch": ("ERROR: Private video", 1)})
    with pytest.raises(show_listing.ListingError):
        show_listing.list_entries("https://www.youtube.com/watch?v=v1", shorts=False, live=False)


def test_probe_failure_raises_listing_error(monkeypatch):
    _fake(monkeypatch, {"private": ("ERROR: Private playlist", 1)})
    with pytest.raises(show_listing.ListingError):
        show_listing.probe_url("https://www.youtube.com/playlist?list=private")


def test_channel_listing_adds_shorts_and_streams_tabs_only_when_ticked(monkeypatch):
    def tab(name):
        return {"_type": "playlist", "entries": [{"id": f"{name}1", "title": name, "duration": 5}]}

    seen = _fake(
        monkeypatch,
        {"/videos": tab("v"), "/shorts": tab("s"), "/streams": tab("l")},
    )
    plain = show_listing.list_entries(CHANNEL, shorts=False, live=False)
    assert seen == [CHANNEL + "/videos"]
    assert [e.section for e in plain] == ["videos"]

    seen.clear()
    full = show_listing.list_entries(CHANNEL, shorts=True, live=True)
    assert seen == [CHANNEL + "/videos", CHANNEL + "/shorts", CHANNEL + "/streams"]
    assert [(e.video_id, e.section) for e in full] == [
        ("v1", "videos"),
        ("s1", "shorts"),
        ("l1", "live"),
    ]
    assert [e.index for e in full] == [1, 1, 1]


def test_non_youtube_probe_reports_no_sections_and_ignores_ticks(monkeypatch):
    dump = {
        "_type": "playlist",
        "id": "c1",
        "title": "Other",
        "webpage_url_basename": "playlist",
        "extractor_key": "Vimeo",
        "entries": [{"id": "x1", "title": "T", "url": "https://other.example/v/x1"}],
    }
    seen = _fake(monkeypatch, {"other.example": dump})
    url = "https://other.example/c1"
    probe = show_listing.probe_url(url)
    assert probe.supports_sections is False
    entries = show_listing.list_entries(url, shorts=True, live=True)
    assert seen[-1] == url
    assert len(seen) == 2
    assert [e.section for e in entries] == ["videos"]


def test_url_is_passed_after_a_double_dash(monkeypatch):
    got = []

    def run(args, timeout):
        got.append(args)
        return _done(CHANNEL_DUMP)

    monkeypatch.setattr(ytdlp, "run", run)
    show_listing.probe_url(CHANNEL, playlists=False)
    assert got[0][-2:] == ["--", CHANNEL]


@pytest.mark.parametrize("url", ["--exec=touch x", "-o/tmp/x"])
def test_a_link_starting_with_a_dash_is_refused_before_running_anything(monkeypatch, url):
    seen = _fake(monkeypatch, {})
    with pytest.raises(show_listing.ListingError):
        show_listing.probe_url(url)
    with pytest.raises(show_listing.ListingError):
        show_listing.list_entries(url, shorts=False, live=False)
    assert seen == []


def test_a_refused_connection_is_not_called_a_bad_link(monkeypatch):
    def run(args, timeout):
        error = "ERROR: Unable to download API page: HTTP Error 429: Too Many Requests"
        return subprocess.CompletedProcess(args, 1, "", error)

    monkeypatch.setattr(show_listing.node_runtime, "try_install", lambda: None)
    monkeypatch.setattr(show_listing.ytdlp, "run", run)
    with pytest.raises(show_listing.ListingError, match="limiting this connection"):
        show_listing.probe_url("https://x.example/list")
