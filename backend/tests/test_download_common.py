import asyncio
import os
import signal
import subprocess
import sys

import pytest

from app.services.download_common import (
    ProcessGroup,
    ResizableSemaphore,
    cookies_to_tempfile,
    resolve_binary,
    subtitle_args,
)


def test_resizable_semaphore_grows_and_shrinks():
    async def run():
        sem = ResizableSemaphore(1)
        await sem.__aenter__()
        sem.resize(3)
        await asyncio.wait_for(sem.__aenter__(), timeout=0.1)
        await asyncio.wait_for(sem.__aenter__(), timeout=0.1)
        with pytest.raises(asyncio.TimeoutError):
            await asyncio.wait_for(sem.__aenter__(), timeout=0.1)
        await sem.__aexit__()
        await sem.__aexit__()
        await sem.__aexit__()
        sem.resize(1)
        await asyncio.wait_for(sem.__aenter__(), timeout=0.1)
        with pytest.raises(asyncio.TimeoutError):
            await asyncio.wait_for(sem.__aenter__(), timeout=0.1)

    asyncio.run(run())


def test_cookies_to_tempfile_roundtrip_and_blank():
    assert cookies_to_tempfile("") is None
    assert cookies_to_tempfile("   \n  ") is None
    path = cookies_to_tempfile("# Netscape HTTP Cookie File\n.x.com\tTRUE\t/\tTRUE\t0\ta\tb\n")
    try:
        assert path is not None and os.path.isfile(path)
        assert ".x.com" in open(path).read()
    finally:
        os.remove(path)


def test_resolve_binary_prefers_dest_then_path(tmp_path):
    missing = tmp_path / "nope"
    assert resolve_binary(str(missing), "definitely-not-a-real-bin-xyz") is None
    real = tmp_path / "mybin"
    real.write_text("#!/bin/sh\necho hi\n")
    os.chmod(real, 0o755)
    assert resolve_binary(str(real), "whatever") == str(real)


@pytest.mark.heavy
def test_process_group_cancel_sends_signal_then_escalates():
    pg = ProcessGroup()
    code = (
        "import signal, sys, time; "
        "signal.signal(signal.SIGINT, signal.SIG_IGN); "
        "sys.stdout.write('ready\\n'); sys.stdout.flush(); "
        "time.sleep(30)"
    )
    proc = subprocess.Popen(
        [sys.executable, "-c", code],
        stdout=subprocess.PIPE,
        text=True,
        start_new_session=True,
    )
    assert proc.stdout.readline() == "ready\n"
    pg.register(1, proc)
    assert pg.cancel(1, sig=signal.SIGINT, escalate_after=0.5) is True
    assert proc.wait(timeout=5) == -signal.SIGKILL
    pg.unregister(1)
    assert pg.is_cancelled(1) is True
    pg.discard(1)
    assert pg.is_cancelled(1) is False


def test_process_group_cancel_no_process_returns_false():
    pg = ProcessGroup()
    assert pg.cancel(99) is False
    assert pg.is_cancel_requested(99) is True
    pg.clear_cancel_requested(99)
    assert pg.is_cancel_requested(99) is False


def _output_template(cmd: list[str]) -> str:
    return cmd[cmd.index("-o") + 1]


def test_build_ytdlp_cmd_group_by_uploader_toggles_dir_segment():
    from app.services.downloader import build_ytdlp_cmd

    plain = build_ytdlp_cmd("http://x/v", "/out", {})
    assert _output_template(plain) == "/out/%(title)s.%(ext)s"

    grouped = build_ytdlp_cmd("http://x/v", "/out", {"group_by_uploader": True})
    assert _output_template(grouped) == "/out/%(uploader,channel,Unknown)s/%(title)s.%(ext)s"

    grouped_suffix = build_ytdlp_cmd(
        "http://x/v", "/out", {"group_by_uploader": True, "_output_title_suffix": " (2)"}
    )
    assert (
        _output_template(grouped_suffix)
        == "/out/%(uploader,channel,Unknown)s/%(title)s (2).%(ext)s"
    )


def test_build_ytdlp_cmd_never_puts_raw_title_in_output_template():
    from app.services.downloader import build_ytdlp_cmd

    tmpl = _output_template(
        build_ytdlp_cmd("http://x/v", "/out", {"_output_title_override": "AC/DC – Live"})
    )
    assert tmpl == "/out/%(title)s.%(ext)s"
    assert "AC/DC" not in tmpl


def test_collision_suffix_returns_counter_not_title(tmp_path):
    from app.services.downloader import _collision_suffix

    assert _collision_suffix(str(tmp_path), "Some Title") == ""
    (tmp_path / "AC⧸DC – Live.mp3").write_bytes(b"x")
    assert _collision_suffix(str(tmp_path), "AC/DC – Live") == " (1)"
    (tmp_path / "AC⧸DC – Live (1).m4a").write_bytes(b"x")
    assert _collision_suffix(str(tmp_path), "AC/DC – Live") == " (2)"


def test_concurrent_same_title_downloads_get_distinct_names(tmp_path):
    from app.services.downloader import _reserve_collision_suffix

    s1, rel1 = _reserve_collision_suffix(str(tmp_path), "index")
    s2, rel2 = _reserve_collision_suffix(str(tmp_path), "index")
    s3, rel3 = _reserve_collision_suffix(str(tmp_path), "index")
    assert (s1, s2, s3) == ("", " (1)", " (2)")
    rel2()
    s4, rel4 = _reserve_collision_suffix(str(tmp_path), "index")
    assert s4 == " (1)"
    for rel in (rel1, rel3, rel4):
        rel()


def test_cleanup_only_touches_own_suffixed_files(tmp_path):
    from app.services.downloader import _cleanup_part_files

    mine = ["index (1).mp4.part", "index (1).mp4.ytdl", "index (1).mp4.part-Frag3"]
    theirs = ["index.mp4.part", "index.mp4.ytdl", "index.mp4.part-Frag3", "index (2).mp4.part"]
    for name in mine + theirs:
        (tmp_path / name).write_bytes(b"x")

    _cleanup_part_files(str(tmp_path), "index (1)")

    assert sorted(p.name for p in tmp_path.iterdir()) == sorted(theirs)


def test_retry_options_drops_resolved_suffix():
    import json

    from app.services.downloader import USED_SUFFIX_KEY, retry_options

    out = json.loads(retry_options(json.dumps({USED_SUFFIX_KEY: " (1)", "referer": "x"})))
    assert out == {"referer": "x"}
    assert retry_options('{"a": 1}') == '{"a": 1}'


def test_build_ytdlp_cmd_always_embeds_chapters():
    from app.services.downloader import build_ytdlp_cmd

    assert "--embed-chapters" in build_ytdlp_cmd("http://x/v", "/out", {})


def test_build_ytdlp_cmd_no_limit_rate_support():
    from app.services.downloader import build_ytdlp_cmd

    assert "--limit-rate" not in build_ytdlp_cmd("http://x/v", "/out", {"limit_rate": "2M"})


def test_format_sort_caps_the_short_side_and_selector_has_no_height_filter():
    from app.services.download_common import format_selector, format_sort

    assert format_sort("best") is None
    assert format_sort("1080") == "res:1080"
    for codec in ("auto", "h264", "hevc", "av1", "vp9"):
        fmt, _ = format_selector("1080", codec)
        assert "height" not in fmt
        assert fmt.endswith("/best")


def test_build_ytdlp_cmd_caps_resolution_with_sort_not_height():
    from app.services.downloader import build_ytdlp_cmd

    capped = build_ytdlp_cmd("http://x/v", "/out", {"quality": "720"})
    assert capped[capped.index("-S") + 1] == "res:720"
    assert "height" not in capped[capped.index("-f") + 1]
    assert "-S" not in build_ytdlp_cmd("http://x/v", "/out", {})
    assert "-S" not in build_ytdlp_cmd("http://x/v", "/out", {"quality": "720", "audio_only": True})


def test_parse_impersonate_targets_skips_headers_rules_and_unavailable():
    from app.services.download_common import parse_impersonate_targets

    out = """[info] Available impersonate targets
Client    OS          Source
--------------------------------------------
Chrome    windows-10  curl_cffi
Chrome    macos-14    curl_cffi
Edge      -           curl_cffi (unavailable)
Safari    -           curl_cffi
"""
    assert parse_impersonate_targets(out) == ["Chrome", "Safari"]
    legacy = "Available impersonate targets:\n----\n  chrome-131   curl_cffi\n"
    assert parse_impersonate_targets(legacy) == ["chrome-131"]
    assert parse_impersonate_targets("") == []


def test_embed_metadata_args_name_the_tag_with_a_zero_default():
    from app.services.download_common import embed_metadata_args

    assert embed_metadata_args() == [
        "--embed-metadata",
        "--parse-metadata",
        "%(view_count|0)s:%(meta_VIEW_COUNT)s",
        "--ppa",
        "Metadata+ffmpeg_o:-movflags use_metadata_tags",
    ]


def test_build_ytdlp_cmd_view_count_follows_embed_metadata():
    from app.services.download_common import embed_metadata_args
    from app.services.downloader import build_ytdlp_cmd

    on = build_ytdlp_cmd("http://x/v", "/out", {})
    assert embed_metadata_args()[2] in on
    off = build_ytdlp_cmd("http://x/v", "/out", {"embed_metadata": False})
    assert "--parse-metadata" not in off
    assert "--ppa" not in off


@pytest.mark.media
@pytest.mark.parametrize(
    ("ext", "info", "want"),
    [
        ("mkv", {"view_count": 83790}, {"VIEW_COUNT": "83790"}),
        ("mp4", {"view_count": None}, {"VIEW_COUNT": "0"}),
    ],
)
def test_view_count_round_trip_through_ytdlp_postprocessing(tmp_path, info, want, ext):
    import json

    pytest.importorskip("yt_dlp")
    from app.services.download_common import embed_metadata_args

    src = tmp_path / f"src.{ext}"
    codec = ["-c:v", "libvpx"] if ext == "webm" else []
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=d=1:s=64x64:r=10"]
        + [*codec, str(src)],
        check=True,
    )
    info_json = tmp_path / "info.json"
    info_json.write_text(
        json.dumps(
            {
                "id": "x",
                "title": "t",
                "url": src.as_uri(),
                "ext": ext,
                "extractor": "generic",
                "extractor_key": "Generic",
                "webpage_url": "http://x/v",
                "_type": "video",
                **info,
            }
        )
    )
    out = tmp_path / "out"
    subprocess.run(
        [sys.executable, "-m", "yt_dlp", "--enable-file-urls", "--load-info-json", str(info_json)]
        + [*embed_metadata_args(), "-q", "-o", f"{out}/o.%(ext)s"],
        check=True,
    )
    probe = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format_tags",
            "-of",
            "json",
            str(out / f"o.{ext}"),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    tags = json.loads(probe.stdout)["format"]["tags"]
    assert {k: tags[k] for k in want} == want


@pytest.mark.parametrize(
    ("langs", "asked"),
    [
        ("en", "en,en-.*"),
        ("en, fr", "en,fr,en-.*,fr-.*"),
        ("", "en,en-.*"),
        ("en-US,en.*", "en-US,en.*"),
    ],
)
def test_subtitles_are_the_creators_own_with_regional_ones(langs, asked):
    """Without `--write-auto-subs`: a machine translation is answered with a 429."""
    assert subtitle_args(langs) == ["--write-subs", "--sub-langs", asked]
