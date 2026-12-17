import shlex

from app.services.downloader import build_ytdlp_cmd
from app.services.reencode import is_deep


def _encode_args(options):
    cmd = build_ytdlp_cmd("http://x/v", "/out", {"trim_start": "1", "trim_end": "3", **options})
    return cmd, shlex.split(cmd[cmd.index("--downloader-args") + 1].removeprefix("ffmpeg_o:"))


def test_trim_cuts_exactly_and_overrides_the_container():
    cmd, encode = _encode_args({})
    assert cmd[cmd.index("--download-sections") + 1] == "*1-3"
    assert "--force-keyframes-at-cuts" in cmd
    assert [cmd[i + 1] for i, a in enumerate(cmd) if a == "--merge-output-format"][-1] == "mp4"
    assert encode[:2] == ["-c:v", "libx264"]
    assert encode[-4:] == ["-c:a", "aac", "-b:a", "192k"]


def test_a_deep_source_trims_to_hevc_and_keeps_its_depth():
    _, encode = _encode_args({"_ten_bit": True})
    assert encode[:2] == ["-c:v", "libx265"]
    assert "-pix_fmt" not in encode


def test_audio_trim_is_not_re_encoded_as_video_and_no_trim_changes_nothing():
    cmd = build_ytdlp_cmd("http://x/v", "/out", {"trim_start": "1", "audio_only": True})
    assert "--download-sections" in cmd and "--downloader-args" not in cmd
    assert "--download-sections" not in build_ytdlp_cmd("http://x/v", "/out", {})


def test_is_deep_reads_the_codec_string_and_the_dynamic_range():
    assert is_deep("av01.0.12M.10.0.110", "SDR")
    assert is_deep("vp09.02.51.10", None)
    assert is_deep("av01.0.08M.08", "HDR10")
    assert not is_deep("av01.0.12M.08", "SDR")
    assert not is_deep("avc1.640028", None)
