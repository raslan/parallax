import os
import re
import subprocess

import pytest

import app.services.toolbox as tb
from app.services.encoder import encoder_for_codec
from app.services.gpu_pool import GPUDevice
from app.services.toolbox import (
    _build_toolbox_cmd,
    _nearest_keyframe_at_or_before,
    _parse_last_keyframe_at_or_before,
    _toolbox_fix_one,
    parse_channel_rms,
)


@pytest.fixture(autouse=True)
def _private_db(fs_db, monkeypatch):
    """Keeping the original looks the file's row up; the app's own database has no tables unless
    an earlier test file happened to start the app."""
    monkeypatch.setattr(tb, "SessionLocal", fs_db)


def test_build_cmd_plain_copy_no_fixes():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=120.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
    )
    assert cmd[cmd.index("-c:v") + 1] == "copy"
    assert cmd[cmd.index("-c:a") + 1] == "copy"
    assert "-ss" not in cmd
    assert "-t" not in cmd


def test_build_cmd_trim_both_ends():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=100.0,
        trim_start=5.0,
        trim_end=10.0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
    )
    assert cmd[cmd.index("-ss") + 1] == "5.0"
    assert cmd[cmd.index("-t") + 1] == "85.0"


def test_build_cmd_trim_clip_len_is_plain_subtraction_no_floor():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=100.0,
        trim_start=5.0,
        trim_end=10.0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
    )
    assert cmd[cmd.index("-t") + 1] == "85.0"


def test_build_cmd_rotate_forces_video_reencode():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=90,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="h264",
    )
    assert cmd[cmd.index("-c:v") + 1] == encoder_for_codec("h264")
    assert cmd[cmd.index("-vf") + 1] == "transpose=1"


def test_build_cmd_force_video_reencode_without_rotate():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=3.0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        force_video_reencode=True,
    )
    assert cmd[cmd.index("-c:v") + 1] != "copy"
    assert cmd[cmd.index("-ss") + 1] == "3.0"
    assert "-t" not in cmd  # nothing trimmed from the end


def test_build_cmd_force_video_reencode_uses_source_codec():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=3.0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="hevc",
        force_video_reencode=True,
    )
    encoder = cmd[cmd.index("-c:v") + 1]
    assert encoder == encoder_for_codec("hevc")
    assert encoder != encoder_for_codec(None)


def test_build_cmd_no_force_reencode_keeps_copy():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=3.0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        force_video_reencode=False,
    )
    assert cmd[cmd.index("-c:v") + 1] == "copy"


def test_build_cmd_force_video_reencode_default_is_false():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=3.0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
    )
    assert cmd[cmd.index("-c:v") + 1] == "copy"


def test_build_cmd_rotate_270_uses_transpose_2():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=270,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="h264",
    )
    assert cmd[cmd.index("-vf") + 1] == "transpose=2"


def test_build_cmd_rotate_180_double_transpose():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=180,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="h264",
    )
    assert cmd[cmd.index("-vf") + 1] == "transpose=1,transpose=1"


def test_build_cmd_rotate_hevc_source_uses_hevc_encoder():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=90,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="hevc",
    )
    assert cmd[cmd.index("-c:v") + 1] == encoder_for_codec("hevc")


def test_build_cmd_rotate_no_source_codec_defaults_to_h264_encoder():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=90,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
    )
    assert cmd[cmd.index("-c:v") + 1] == encoder_for_codec(None)


def test_build_cmd_rotate_maps_only_primary_video_stream():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=90,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="h264",
    )
    assert cmd[cmd.index("-map") + 1] == "0:v:0"


def test_build_cmd_audio_channel_left_forces_audio_reencode():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel="left",
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
    )
    assert cmd[cmd.index("-af") + 1] == "pan=stereo|c0=c0|c1=c0"
    assert cmd[cmd.index("-c:a") + 1] == "aac"
    assert cmd[cmd.index("-c:v") + 1] == "copy"


def test_build_cmd_audio_channel_right():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel="right",
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
    )
    assert cmd[cmd.index("-af") + 1] == "pan=stereo|c0=c1|c1=c1"


def test_build_cmd_normalize_chains_after_pan():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel="right",
        rotate_deg=None,
        normalize=True,
        faststart=False,
        sync_offset_ms=None,
    )
    af = cmd[cmd.index("-af") + 1]
    assert af == "pan=stereo|c0=c1|c1=c1,loudnorm=I=-16:TP=-1.5:LRA=11"


def test_build_cmd_normalize_alone():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=True,
        faststart=False,
        sync_offset_ms=None,
    )
    assert cmd[cmd.index("-af") + 1] == "loudnorm=I=-16:TP=-1.5:LRA=11"
    assert cmd[cmd.index("-c:a") + 1] == "aac"


def test_build_cmd_faststart_only_for_mp4_like():
    cmd_mp4 = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=True,
        sync_offset_ms=None,
    )
    assert "-movflags" in cmd_mp4

    cmd_mkv = _build_toolbox_cmd(
        "/lib/movie.mkv",
        "/lib/movie.fixing.mkv",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=True,
        sync_offset_ms=None,
    )
    assert "-movflags" not in cmd_mkv


def test_build_cmd_sync_offset_uses_dual_input():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=250.0,
    )
    assert cmd.count("-i") == 2
    assert cmd[cmd.index("-itsoffset") + 1] == "0.25"
    assert cmd[cmd.index("-map") + 1] == "0:v:0"
    assert cmd[cmd.index("-map") + 3] == "1:a?"


def test_build_cmd_sync_offset_alone_keeps_audio_copy():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=250.0,
    )
    assert cmd[cmd.index("-c:a") + 1] == "copy"


def test_build_cmd_trim_applies_ss_to_both_inputs_with_sync_offset():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=5.0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=100.0,
    )
    assert cmd.count("-ss") == 2


def test_build_cmd_no_sync_offset_uses_single_input():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
    )
    assert cmd.count("-i") == 1
    assert cmd[cmd.index("-map") + 1] == "0:v:0"
    assert cmd[cmd.index("-map") + 3] == "0:a?"


def test_build_cmd_maps_subtitles_and_chapters():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
    )
    assert "0:s?" in cmd
    assert cmd[cmd.index("-map_chapters") + 1] == "0"
    assert cmd[cmd.index("-c:s") + 1] == "copy"


def test_build_cmd_maps_subtitles_and_chapters_with_dual_input():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=250.0,
    )
    assert "0:s?" in cmd
    assert cmd[cmd.index("-map_chapters") + 1] == "0"
    assert cmd[cmd.index("-c:s") + 1] == "copy"


def test_parse_channel_rms_two_channels():
    astats_output = """
[Parsed_astats_0 @ 0x1] Channel: 1
[Parsed_astats_0 @ 0x1] RMS level dB: -14.235
[Parsed_astats_0 @ 0x1] Channel: 2
[Parsed_astats_0 @ 0x1] RMS level dB: -48.902
"""
    rms = parse_channel_rms(astats_output)
    assert rms[1] == -14.235
    assert rms[2] == -48.902


def test_parse_channel_rms_handles_silent_channel():
    astats_output = """
Channel: 1
RMS level dB: -10.0
Channel: 2
RMS level dB: -inf
"""
    rms = parse_channel_rms(astats_output)
    assert rms[2] == float("-inf")


def test_parse_last_keyframe_finds_last_before_target():
    csv_output = (
        "0.000000,K_\n"
        "0.500000,__\n"
        "1.000000,__\n"
        "3.337000,K_\n"
        "3.500000,__\n"
        "7.841000,K_\n"
    )
    assert _parse_last_keyframe_at_or_before(csv_output, 3.5) == 3.337


def test_parse_last_keyframe_only_keyframe_at_zero():
    csv_output = "0.000000,K_\n" "0.500000,__\n" "1.000000,__\n"
    assert _parse_last_keyframe_at_or_before(csv_output, 1.0) == 0.0


def test_parse_last_keyframe_ignores_keyframes_after_target():
    csv_output = "0.000000,K_\n" "5.000000,K_\n"
    assert _parse_last_keyframe_at_or_before(csv_output, 2.0) == 0.0


def test_parse_last_keyframe_no_keyframe_data_returns_none():
    assert _parse_last_keyframe_at_or_before("", 3.0) is None


def test_nearest_keyframe_returns_none_when_ffprobe_missing(monkeypatch):
    monkeypatch.setattr(
        subprocess, "run", lambda *a, **k: (_ for _ in ()).throw(FileNotFoundError())
    )
    assert _nearest_keyframe_at_or_before("/lib/movie.mp4", 5.0) is None


def test_nearest_keyframe_returns_none_on_timeout(monkeypatch):
    def raise_timeout(*a, **k):
        raise subprocess.TimeoutExpired(cmd="ffprobe", timeout=30)

    monkeypatch.setattr(subprocess, "run", raise_timeout)
    assert _nearest_keyframe_at_or_before("/lib/movie.mp4", 5.0) is None


def test_nearest_keyframe_returns_none_on_garbage_output(monkeypatch):
    class FakeProc:
        stdout = "not,valid,csv\ngarbage\n"

    monkeypatch.setattr(subprocess, "run", lambda *a, **k: FakeProc())
    assert _nearest_keyframe_at_or_before("/lib/movie.mp4", 5.0) is None


class _EmptyReadline:
    """Stand-in for a Popen.stdout pipe: readline() immediately signals EOF."""

    def readline(self):
        return ""


class _FakePopen:
    """Stand-in for subprocess.Popen that records the ffmpeg argv and reports
    instant success, so _toolbox_fix_one's decision logic can be exercised
    without actually invoking ffmpeg."""

    last_cmd: list[str] | None = None

    def __init__(self, cmd, stdout=None, stderr=None, text=None):
        _FakePopen.last_cmd = cmd
        self.stdout = _EmptyReadline()
        self.returncode = 0
        # Only real outputs are absolute paths; the encoder probe (`ffmpeg -encoders`) also lands
        # here and its last argv element must not become a file in the working directory.
        if os.path.isabs(cmd[-1]):
            with open(cmd[-1], "wb") as f:
                f.write(b"fake output")

    def wait(self):
        return 0

    def kill(self):
        pass


def _patch_ffprobe_duration(monkeypatch, duration: float):
    real_run = subprocess.run

    def fake_run(cmd, *a, **k):
        if cmd[0] == "ffprobe" and "format=duration" in cmd:

            class FakeProc:
                stdout = f"{duration}\n"

            return FakeProc()
        return real_run(cmd, *a, **k)

    monkeypatch.setattr(subprocess, "run", fake_run)
    # The packet walk behind a trim: the source is `duration` long, the output lost the 3 s the
    # trim tests ask for.
    monkeypatch.setattr(
        "app.services.media_length.packet_length",
        lambda path, **k: duration - 3 if ".compressing" in path else duration,
    )


def test_toolbox_fix_one_force_reencode_when_keyframe_far(monkeypatch, tmp_path):
    src = tmp_path / "movie.mp4"
    src.write_bytes(b"fake")
    _patch_ffprobe_duration(monkeypatch, 60.0)
    monkeypatch.setattr(
        "app.services.toolbox._nearest_keyframe_at_or_before", lambda path, target: 0.0
    )
    monkeypatch.setattr(subprocess, "Popen", _FakePopen)

    notes = []
    ok, err, final_path, _gpu = _toolbox_fix_one(
        str(src),
        {"trim_start": 3.0},
        job_id=1,
        note_cb=lambda msg, level="info": notes.append(msg),
    )
    assert ok is True
    assert final_path == str(src)
    assert _FakePopen.last_cmd[_FakePopen.last_cmd.index("-c:v") + 1] != "copy"
    assert any("re-encoding video" in n for n in notes)


def test_toolbox_fix_one_keeps_copy_when_keyframe_near(monkeypatch, tmp_path):
    src = tmp_path / "movie.mp4"
    src.write_bytes(b"fake")
    _patch_ffprobe_duration(monkeypatch, 60.0)
    monkeypatch.setattr(
        "app.services.toolbox._nearest_keyframe_at_or_before", lambda path, target: 2.9
    )
    monkeypatch.setattr(subprocess, "Popen", _FakePopen)

    notes = []
    ok, err, final_path, _gpu = _toolbox_fix_one(
        str(src),
        {"trim_start": 3.0},
        job_id=1,
        # Only the info notes: the fake file's streams cannot be read, which is a warning.
        note_cb=lambda msg, level="info": level == "info" and notes.append(msg),
    )
    assert ok is True
    assert final_path == str(src)
    assert _FakePopen.last_cmd[_FakePopen.last_cmd.index("-c:v") + 1] == "copy"
    assert notes == []


def test_toolbox_fix_one_remuxes_webm_to_mkv_on_forced_reencode(monkeypatch, tmp_path):
    src = tmp_path / "movie.webm"
    src.write_bytes(b"fake")
    _patch_ffprobe_duration(monkeypatch, 60.0)
    monkeypatch.setattr(
        "app.services.toolbox._nearest_keyframe_at_or_before", lambda path, target: 0.0
    )
    monkeypatch.setattr(subprocess, "Popen", _FakePopen)

    ok, err, final_path, _gpu = _toolbox_fix_one(str(src), {"trim_start": 3.0}, job_id=1)

    assert ok is True
    expected_dst = str(tmp_path / "movie.mkv")
    assert final_path == expected_dst
    # ffmpeg writes to a short `.compressing-<pid>-<tid>.mkv` sibling, then it moves to movie.mkv
    out = _FakePopen.last_cmd[-1]
    assert os.path.dirname(out) == str(tmp_path)
    assert re.fullmatch(r"\.compressing-\d+-\d+\.mkv", os.path.basename(out))
    assert _FakePopen.last_cmd[_FakePopen.last_cmd.index("-c:v") + 1] != "copy"
    vf = _FakePopen.last_cmd[_FakePopen.last_cmd.index("-vf") + 1]
    assert "setpts=PTS-STARTPTS" in vf
    assert _FakePopen.last_cmd[_FakePopen.last_cmd.index("-c:a") + 1] == "aac"
    af = _FakePopen.last_cmd[_FakePopen.last_cmd.index("-af") + 1]
    assert "asetpts=PTS-STARTPTS" in af
    assert os.path.exists(expected_dst)


def test_toolbox_fix_one_extensionless_source_defaults_to_mkv(monkeypatch, tmp_path):
    src = tmp_path / "movie"
    src.write_bytes(b"fake")
    _patch_ffprobe_duration(monkeypatch, 60.0)
    monkeypatch.setattr(subprocess, "Popen", _FakePopen)

    ok, err, final_path, _gpu = _toolbox_fix_one(str(src), {"rotate_deg": 90}, job_id=1)

    assert ok is True
    assert final_path == str(tmp_path / "movie.mkv")


def test_toolbox_fix_one_rotate_only_remux_no_pts_rebase(monkeypatch, tmp_path):
    src = tmp_path / "movie.webm"
    src.write_bytes(b"fake")
    _patch_ffprobe_duration(monkeypatch, 60.0)
    monkeypatch.setattr(subprocess, "Popen", _FakePopen)

    ok, err, final_path, _gpu = _toolbox_fix_one(str(src), {"rotate_deg": 90}, job_id=1)

    assert ok is True
    expected_dst = str(tmp_path / "movie.mkv")
    assert final_path == expected_dst
    assert _FakePopen.last_cmd[_FakePopen.last_cmd.index("-c:v") + 1] != "copy"
    vf = _FakePopen.last_cmd[_FakePopen.last_cmd.index("-vf") + 1]
    assert "transpose=1" in vf
    assert "setpts" not in vf
    assert _FakePopen.last_cmd[_FakePopen.last_cmd.index("-c:a") + 1] == "copy"


def test_build_cmd_copy_mode_uses_keyframe_snapped_seek_for_clip_len():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=100.0,
        trim_start=3.0,
        trim_end=10,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        copy_seek_start=2.9,
    )
    assert cmd[cmd.index("-c:v") + 1] == "copy"
    assert cmd[cmd.index("-t") + 1] == "87.1"


def test_build_cmd_force_reencode_ignores_copy_seek_start_for_clip_len():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=100.0,
        trim_start=3.0,
        trim_end=10,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        force_video_reencode=True,
        copy_seek_start=0.0,
    )
    assert cmd[cmd.index("-t") + 1] == "87.0"


def test_build_cmd_rebase_pts_adds_setpts_and_forces_audio_reencode():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mkv",
        "/lib/movie.fixing.mkv",
        duration=60.0,
        trim_start=3.0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        force_video_reencode=True,
        rebase_pts=True,
    )
    assert "setpts=PTS-STARTPTS" in cmd[cmd.index("-vf") + 1]
    assert "asetpts=PTS-STARTPTS" in cmd[cmd.index("-af") + 1]
    assert cmd[cmd.index("-c:a") + 1] == "aac"


def test_build_cmd_no_rebase_pts_no_setpts():
    cmd = _build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=3.0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        force_video_reencode=True,
    )
    assert "-vf" not in cmd


def test_parse_last_keyframe_malformed_lines_are_skipped():
    csv_output = (
        "not,valid,csv,too,many,fields\n" "0.000000,K_\n" "garbage\n" "abc,K_\n" "2.000000,K_\n"
    )
    assert _parse_last_keyframe_at_or_before(csv_output, 2.0) == 2.0


def _nvidia(index="0"):
    return GPUDevice(vendor="nvidia", index=index, label="card", family="nvenc")


def test_build_cmd_reencode_pins_nvenc_device(monkeypatch):
    import app.services.toolbox as tb

    monkeypatch.setattr(tb, "encoder_for_codec", lambda codec: "hevc_nvenc")

    cmd = tb._build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=90,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="av1",
        gpu=_nvidia("1"),
    )

    assert cmd[cmd.index("-hwaccel_device") + 1] == "1"
    assert cmd[cmd.index("-gpu") + 1] == "1"
    assert cmd.index("-hwaccel_device") < cmd.index("-i")


def test_build_cmd_no_reencode_ignores_gpu_param():
    import app.services.toolbox as tb

    cmd = tb._build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        gpu=_nvidia(),
    )

    assert "-hwaccel" not in cmd
    assert cmd[cmd.index("-c:v") + 1] == "copy"


def test_build_cmd_reencode_no_gpu_omits_pinning(monkeypatch):
    import app.services.toolbox as tb

    monkeypatch.setattr(tb, "encoder_for_codec", lambda codec: "hevc_nvenc")

    cmd = tb._build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=90,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="av1",
        gpu=None,
    )

    assert "-hwaccel_device" not in cmd
    assert "-gpu" not in cmd
    assert cmd[cmd.index("-hwaccel") + 1] == "cuda"


def _rotate_nvenc_cmd(monkeypatch, rotate_deg, trim_start=0, gpu=None):
    import app.services.toolbox as tb

    monkeypatch.setattr(tb, "encoder_for_codec", lambda codec: "hevc_nvenc")
    return tb._build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=trim_start,
        trim_end=0,
        audio_channel=None,
        rotate_deg=rotate_deg,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="h264",
        gpu=gpu,
    )


@pytest.mark.parametrize("rotate_deg", [90, 180, 270])
def test_build_cmd_nvenc_rotate_keeps_frames_on_cpu_for_software_filter(monkeypatch, rotate_deg):
    # transpose is a CPU filter — with -hwaccel_output_format cuda the decoded
    # frames stay in GPU memory and ffmpeg fails with "Impossible to convert
    # between the formats" → "Could not open encoder" (-22).
    cmd = _rotate_nvenc_cmd(monkeypatch, rotate_deg, gpu=_nvidia())

    assert "-vf" in cmd
    assert "-hwaccel_output_format" not in cmd
    assert cmd[cmd.index("-hwaccel") + 1] == "cuda"  # decode still on GPU


def test_build_cmd_nvenc_forced_reencode_without_filter_keeps_cuda_frames(monkeypatch):
    import app.services.toolbox as tb

    monkeypatch.setattr(tb, "encoder_for_codec", lambda codec: "hevc_nvenc")
    cmd = tb._build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=5.0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=None,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="h264",
        force_video_reencode=True,
    )

    assert "-vf" not in cmd
    assert cmd[cmd.index("-hwaccel_output_format") + 1] == "cuda"


def test_build_cmd_nvenc_uses_cq_not_crf(monkeypatch):
    # NVENC has no -crf (ffmpeg silently ignores it → default ~2.5 Mbps, poor
    # quality). It needs -rc vbr -cq, same as compressor._build_compress_cmd.
    cmd = _rotate_nvenc_cmd(monkeypatch, 90)

    assert "-crf" not in cmd
    assert cmd[cmd.index("-rc:v") + 1] == "vbr"
    assert cmd[cmd.index("-cq:v") + 1] == "18"
    assert cmd[cmd.index("-preset") + 1] == "p5"  # legacy "medium" is not an NVENC preset


def _vaapi(index="/dev/dri/renderD128"):
    return GPUDevice(vendor="intel", index=index, label="renderD128", family="vaapi")


def _reencode_vaapi_cmd(monkeypatch, rotate_deg, trim_start=0, force=False):
    import app.services.toolbox as tb

    monkeypatch.setattr(tb, "encoder_for_codec", lambda codec: "h264_vaapi")
    return tb._build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=trim_start,
        trim_end=0,
        audio_channel=None,
        rotate_deg=rotate_deg,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="h264",
        force_video_reencode=force,
        gpu=_vaapi(),
    )


@pytest.mark.parametrize("rotate_deg", [90, 180, 270])
def test_build_cmd_vaapi_rotate_uploads_after_cpu_filter(monkeypatch, rotate_deg):
    # transpose is a CPU filter: with -hwaccel_output_format vaapi the decoded
    # surfaces can't feed it ("Impossible to convert between the formats" → -22).
    # transpose_vaapi isn't an option either — it needs driver VPP support, which
    # e.g. Intel Gen9.5 iHD lacks ("requested VAProfile is not supported").
    cmd = _reencode_vaapi_cmd(monkeypatch, rotate_deg)

    assert "-hwaccel_output_format" not in cmd
    assert cmd[cmd.index("-hwaccel") + 1] == "vaapi"
    assert cmd[cmd.index("-hwaccel_device") + 1] == "/dev/dri/renderD128"
    vf = cmd[cmd.index("-vf") + 1]
    assert vf.startswith("transpose=")
    assert vf.endswith("format=nv12,hwupload")


def test_build_cmd_vaapi_forced_reencode_without_filter_keeps_vaapi_frames(monkeypatch):
    # The decoder falls back to the CPU for what the GPU cannot decode (ffv1, mpeg4, 4:4:4), so
    # the upload takes either kind of frame: surfaces pass through, the rest are uploaded.
    cmd = _reencode_vaapi_cmd(monkeypatch, None, trim_start=5.0, force=True)

    assert cmd[cmd.index("-hwaccel_output_format") + 1] == "vaapi"
    assert cmd[cmd.index("-vf") + 1] == "format=nv12|vaapi,hwupload"


def _trim_reencode_cmd(encoder, source_codec, **kwargs):
    return _build_toolbox_cmd(
        "in.mp4",
        "out.mp4",
        10.0,
        3,
        0,
        None,
        None,
        False,
        False,
        None,
        source_codec=source_codec,
        force_video_reencode=True,
        gpu=_vaapi(),
        encoder=encoder,
        **kwargs,
    )


def test_vaapi_trim_reencode_uploads_a_ten_bit_source_as_p010():
    cmd = _trim_reencode_cmd("hevc_vaapi", "hevc", ten_bit=True)

    assert cmd[cmd.index("-vf") + 1] == "format=p010|vaapi,hwupload"


def test_vaapi_decodes_av1_on_the_cpu():
    # With -hwaccel ffmpeg picks its own av1 decoder, which has no software fallback: on a GPU
    # without AV1 decoding it fails (or crashes).
    cmd = _trim_reencode_cmd("hevc_vaapi", "av1")

    assert "-hwaccel" not in cmd
    assert cmd[cmd.index("-init_hw_device") + 1] == "vaapi=va:/dev/dri/renderD128"
    assert cmd[cmd.index("-filter_hw_device") + 1] == "va"
    assert cmd[cmd.index("-vf") + 1] == "format=nv12,hwupload"


def test_build_cmd_uses_a_passed_encoder():
    cmd = _build_toolbox_cmd(
        "in.mkv",
        "out.mkv",
        10.0,
        0,
        0,
        None,
        90,
        False,
        False,
        None,
        source_codec="h264",
        encoder="libx264",
    )
    assert "libx264" in cmd and "h264_nvenc" not in cmd


def test_build_cmd_keeps_resolving_when_no_encoder_is_passed(monkeypatch):
    monkeypatch.setattr(tb, "encoder_for_codec", lambda c: "h264_nvenc")
    cmd = _build_toolbox_cmd(
        "in.mkv", "out.mkv", 10.0, 0, 0, None, 90, False, False, None, source_codec="h264"
    )
    assert "h264_nvenc" in cmd


def test_build_cmd_qsv_reencode_sets_a_constant_quality(monkeypatch):
    import app.services.toolbox as tb

    monkeypatch.setattr(tb, "encoder_for_codec", lambda codec: "h264_qsv")
    cmd = tb._build_toolbox_cmd(
        "/lib/movie.mp4",
        "/lib/movie.fixing.mp4",
        duration=60.0,
        trim_start=0,
        trim_end=0,
        audio_channel=None,
        rotate_deg=90,
        normalize=False,
        faststart=False,
        sync_offset_ms=None,
        source_codec="h264",
    )
    # `-crf` does not exist on QSV encoders: without a quality it falls back to a low bitrate
    assert "-crf" not in cmd
    assert cmd[cmd.index("-global_quality") + 1] == "11"


def test_build_cmd_vaapi_reencode_sets_a_constant_quality(monkeypatch):
    cmd = _reencode_vaapi_cmd(monkeypatch, 90)

    assert "-crf" not in cmd
    assert cmd[cmd.index("-rc_mode") + 1] == "CQP"
    assert cmd[cmd.index("-qp") + 1] == "12"


@pytest.mark.parametrize("rotate_deg", [90, 180])
def test_rotating_an_odd_sized_video_crops_it_to_even(tmp_path, rotate_deg):
    src = str(tmp_path / "in.mp4")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=722x405:rate=10:d=1"]
        + ["-vf", "format=yuv420p", "-c:v", "mpeg4", src],
        check=True,
    )
    notes = []

    ok, err, final, _ = _toolbox_fix_one(
        src,
        {"rotate_deg": rotate_deg},
        1,
        note_cb=notes.append,
        keep_original=False,
        force_cpu=True,
    )

    assert ok, err
    size = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries"]
        + ["stream=width,height", "-of", "csv=p=0", final],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    assert size == ("404,722" if rotate_deg == 90 else "722,404")
    assert any("722x405" in n for n in notes)


@pytest.mark.parametrize(
    "encoder, vf",
    [
        ("hevc_nvenc", "crop=iw:ih:0:0"),
        ("hevc_vaapi", "crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0,format=nv12,hwupload"),
    ],
)
def test_trim_reencode_of_an_odd_source_crops_in_system_memory(encoder, vf):
    cmd = _build_toolbox_cmd(
        "in.mp4",
        "out.mp4",
        10.0,
        3,
        0,
        None,
        None,
        False,
        False,
        None,
        source_codec="hevc",
        force_video_reencode=True,
        gpu=GPUDevice(vendor="x", index="0", label="x", family="x"),
        encoder=encoder,
        odd_size=True,
    )

    assert cmd[cmd.index("-vf") + 1] == vf
    assert "-hwaccel_output_format" not in cmd
    # NVDEC would round the odd size up before the crop could see it
    assert ("-hwaccel" in cmd) == (encoder == "hevc_vaapi")


@pytest.mark.parametrize(
    "encoder, rotate_deg, odd_size, vf",
    [
        (
            "hevc_vaapi",
            None,
            True,
            "crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0,format=p010,hwupload",
        ),
        ("hevc_vaapi", 90, False, "transpose=1,format=p010,hwupload"),
        # hardware H.264 has no 10-bit profile
        ("h264_vaapi", 90, False, "transpose=1,format=nv12,hwupload"),
    ],
)
def test_vaapi_upload_keeps_the_depth_of_a_ten_bit_source(encoder, rotate_deg, odd_size, vf):
    cmd = _build_toolbox_cmd(
        "in.mkv",
        "out.mkv",
        10.0,
        0,
        0,
        None,
        rotate_deg,
        False,
        False,
        None,
        source_codec="vp9",
        force_video_reencode=True,
        gpu=GPUDevice(vendor="x", index="0", label="x", family="x"),
        encoder=encoder,
        odd_size=odd_size,
        ten_bit=True,
    )

    assert cmd[cmd.index("-vf") + 1] == vf


@pytest.mark.parametrize("pix_fmt, upload", [("yuv420p10le", "p010"), ("yuv420p", "nv12")])
def test_toolbox_reads_the_depth_from_the_source(monkeypatch, tmp_path, pix_fmt, upload):
    src = str(tmp_path / "in.mkv")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=722x405:rate=10:d=1"]
        + ["-vf", f"format={pix_fmt}", "-c:v", "ffv1", src],
        check=True,
    )
    device = GPUDevice(vendor="intel", index="/dev/dri/renderD128", label="x", family="vaapi")

    class Pool:
        def acquire_any(self, exclude=frozenset()):
            return device

        def release(self, gpu):
            pass

    real_popen = subprocess.Popen
    monkeypatch.setattr(
        subprocess,
        "Popen",
        lambda cmd, *a, **k: (
            _FakePopen(cmd, **k) if cmd[0] == "ffmpeg" else real_popen(cmd, *a, **k)
        ),
    )
    monkeypatch.setattr(tb, "encoder_for_codec", lambda codec: "hevc_vaapi")

    ok, err, _final, _gpu = _toolbox_fix_one(
        src, {"rotate_deg": 90}, 1, keep_original=False, gpu_pools={"vaapi": Pool()}
    )

    assert ok, err
    assert _FakePopen.last_cmd[_FakePopen.last_cmd.index("-vf") + 1].endswith(
        f"format={upload},hwupload"
    )


def test_a_ten_bit_h264_video_is_re_encoded_as_hevc(tmp_path):
    # No GPU can write 10-bit H.264, so the re-encode goes to HEVC to keep the depth.
    src = str(tmp_path / "deep.mkv")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=10:duration=1"]
        + ["-pix_fmt", "yuv420p10le", "-c:v", "libx264", src],
        check=True,
    )
    notes: list[str] = []

    ok, err, final, _gpu = _toolbox_fix_one(
        src,
        {"rotate_deg": 90},
        1,
        keep_original=False,
        force_cpu=True,
        note_cb=lambda msg, level="info": notes.append(msg),
    )

    assert ok, err
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,pix_fmt"]
        + ["-of", "csv=p=0", final],
        capture_output=True,
        text=True,
        check=True,
    )
    assert probe.stdout.strip() == "hevc,yuv420p10le"
    assert any("HEVC" in n for n in notes)
