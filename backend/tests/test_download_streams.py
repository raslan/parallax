"""Downloads: the segment-fix option (prepare_stream) and the shared Referer helper.
No network, no yt-dlp."""

import logging

from app.services import downloader
from app.services.downloader import (
    _is_permanent_failure,
    build_ytdlp_cmd,
    prepare_stream,
    referer_value,
)

PLAYLIST = "https://cdn.example/a/master.m3u8"
EMBED = "https://player.example/embed/abc"


class FakeServer:
    """Stands in for UnmaskServer: records how it was built, never opens a socket."""

    instances: list["FakeServer"] = []

    def __init__(self, url, headers):
        self.url, self.headers, self.started = url, headers, False
        FakeServer.instances.append(self)

    def start(self):
        self.started = True
        return "http://127.0.0.1:5555/index.m3u8"

    def stop(self):
        self.started = False


def setup_function():
    FakeServer.instances.clear()


def test_referer_value_forms():
    assert referer_value("", "https://a.example/x") is None
    assert referer_value("  ", "https://a.example/x") is None
    assert referer_value(None, "https://a.example/x") is None
    assert referer_value("auto", "https://a.example/x?y=1") == "https://a.example/x?y=1"
    assert referer_value("origin", "https://a.example/x?y=1") == "https://a.example/"
    assert referer_value("https://r.example/", "https://a.example/x") == "https://r.example/"


def test_nothing_changes_when_the_option_is_off():
    options = {"referer": EMBED}
    prepared = prepare_stream(1, PLAYLIST, options, make_server=FakeServer)
    assert (prepared.url, prepared.server) == (PLAYLIST, None)
    assert options == {"referer": EMBED}
    assert FakeServer.instances == []


def test_unmask_serves_the_playlist_through_the_server_with_the_site_referer():
    options = {"unmask_segments": True, "referer": EMBED}
    prepared = prepare_stream(1, PLAYLIST, options, make_server=FakeServer)
    server = FakeServer.instances[0]
    assert (server.url, server.headers) == (PLAYLIST, {"Referer": EMBED})
    assert prepared.url == "http://127.0.0.1:5555/index.m3u8"
    assert prepared.server is server and server.started
    # yt-dlp talks to the local server, so it must not send the site's referer to it
    assert options["referer"] == ""


def test_the_auto_and_origin_referers_are_worked_out_against_the_real_address():
    prepare_stream(1, PLAYLIST, {"unmask_segments": True, "referer": "origin"}, FakeServer)
    prepare_stream(2, PLAYLIST, {"unmask_segments": True, "referer": "auto"}, FakeServer)
    assert FakeServer.instances[0].headers == {"Referer": "https://cdn.example/"}
    assert FakeServer.instances[1].headers == {"Referer": PLAYLIST}


def test_no_referer_means_no_header():
    prepare_stream(1, PLAYLIST, {"unmask_segments": True}, FakeServer)
    assert FakeServer.instances[0].headers == {}


def test_unmask_ignores_an_address_that_is_not_a_playlist(caplog):
    options = {"unmask_segments": True}
    with caplog.at_level(logging.INFO, logger=downloader.logger.name):
        prepared = prepare_stream(1, "https://site.example/page", options, FakeServer)
    assert prepared.url == "https://site.example/page"
    assert FakeServer.instances == []
    assert "needs a playlist" in caplog.text


def test_command_carries_the_referer_and_the_address():
    cmd = build_ytdlp_cmd(PLAYLIST, "/out", {"referer": EMBED})
    assert cmd[cmd.index("--referer") + 1] == EMBED
    assert cmd[-1] == PLAYLIST


def test_command_without_a_referer_has_no_referer_flag():
    assert "--referer" not in build_ytdlp_cmd(PLAYLIST, "/out", {})


def test_command_embeds_metadata_and_chapters_by_default():
    cmd = build_ytdlp_cmd(PLAYLIST, "/out", {})
    assert "--embed-metadata" in cmd and "--embed-chapters" in cmd


def test_a_row_saved_before_the_options_existed_keeps_embedding():
    # old rows (and their retries) carry options without either key
    cmd = build_ytdlp_cmd(PLAYLIST, "/out", {"quality": "best", "codec": "auto"})
    assert "--embed-metadata" in cmd and "--embed-chapters" in cmd


def test_each_embed_option_can_be_turned_off_on_its_own():
    no_meta = build_ytdlp_cmd(PLAYLIST, "/out", {"embed_metadata": False})
    assert "--embed-metadata" not in no_meta and "--embed-chapters" in no_meta
    no_chapters = build_ytdlp_cmd(PLAYLIST, "/out", {"embed_chapters": False})
    assert "--embed-chapters" not in no_chapters and "--embed-metadata" in no_chapters
    neither = build_ytdlp_cmd(PLAYLIST, "/out", {"embed_metadata": False, "embed_chapters": False})
    assert "--embed-metadata" not in neither and "--embed-chapters" not in neither


def test_an_error_that_names_a_permanent_failure_is_not_retried():
    assert _is_permanent_failure(["ERROR: [youtube] abc: Video unavailable"])
    assert _is_permanent_failure(["noise", "ERROR: Unsupported URL: https://x.example"])


def test_a_warning_that_looks_like_a_permanent_failure_does_not_stop_a_retry():
    lines = [
        "WARNING: ffmpeg not found. The downloaded media will not be merged",
        "WARNING: unable to extract uploader",
        "ERROR: unable to download video data: HTTP Error 503",
    ]
    assert not _is_permanent_failure(lines)


def test_no_error_lines_means_the_failure_is_retried():
    assert not _is_permanent_failure([])
    assert not _is_permanent_failure(["[download] Destination: x.mp4"])
