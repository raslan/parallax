import subprocess

from app.services import encoder as enc
from app.services.gpu_pool import GPUDevice


def test_codec_for_source_follows_the_efficiency_tier():
    assert [enc.codec_for_source(c) for c in ("hevc", "av1", "vp9", "HEVC")] == [
        "hevc",
        "hevc",
        "hevc",
        "hevc",
    ]
    assert [enc.codec_for_source(c) for c in ("h264", "mpeg4", "wmv2", None)] == [
        "h264",
        "h264",
        "h264",
        "h264",
    ]


def test_encoder_for_codec_uses_the_target_codec(monkeypatch):
    monkeypatch.setattr(
        enc, "_encoders", {"h264": "libx264", "hevc": "libx265", "av1": "libsvtav1"}
    )
    assert enc.encoder_for_codec("vp9") == "libx265"
    assert enc.encoder_for_codec("h264") == "libx264"


# ---- choosing an encoder only if a test encode runs ----

_LISTED = " hevc_nvenc hevc_qsv hevc_vaapi libx265 h264_nvenc h264_qsv libx264 libsvtav1"
_INTEL = GPUDevice(vendor="intel", index="/dev/dri/renderD128", label="x", family="qsv")


def _fake_ffmpeg(monkeypatch, passing, listed=_LISTED, timeouts=()):
    """`ffmpeg -encoders` lists `listed`; a test encode passes only for encoders in `passing`."""
    tried = []

    def run(cmd, **kwargs):
        if "-encoders" in cmd:
            return subprocess.CompletedProcess(cmd, 0, stdout=listed)
        name = cmd[cmd.index("-c:v") + 1]
        tried.append(name)
        if name in timeouts:
            raise subprocess.TimeoutExpired(cmd, 15)
        return subprocess.CompletedProcess(cmd, 0 if name in passing else 1, stdout="", stderr="")

    monkeypatch.setattr(enc.subprocess, "run", run)
    monkeypatch.setattr("app.services.gpu_pool.devices_for_family", lambda fam: [_INTEL])
    return tried


def test_a_listed_encoder_that_fails_its_test_encode_is_skipped(monkeypatch):
    _fake_ffmpeg(monkeypatch, passing={"hevc_qsv", "h264_qsv"})
    picked = enc._probe_encoders()
    assert picked["hevc"] == "hevc_qsv" and picked["h264"] == "h264_qsv"


def test_all_hardware_failing_falls_back_to_software(monkeypatch):
    _fake_ffmpeg(monkeypatch, passing=set())
    assert enc._probe_encoders() == {"h264": "libx264", "hevc": "libx265", "av1": "libsvtav1"}


def test_nvenc_wins_over_qsv_when_both_pass(monkeypatch):
    _fake_ffmpeg(monkeypatch, passing={"hevc_nvenc", "hevc_qsv"})
    assert enc._probe_encoders()["hevc"] == "hevc_nvenc"


def test_a_hanging_test_encode_counts_as_a_failure(monkeypatch):
    _fake_ffmpeg(monkeypatch, passing={"hevc_qsv"}, timeouts={"hevc_nvenc"})
    assert enc._probe_encoders()["hevc"] == "hevc_qsv"


def test_software_encoders_are_never_test_encoded(monkeypatch):
    tried = _fake_ffmpeg(monkeypatch, passing=set())
    enc._probe_encoders()
    assert not [n for n in tried if n.startswith("lib")]


def test_a_device_encoder_without_a_device_is_not_run(monkeypatch):
    tried = _fake_ffmpeg(monkeypatch, passing={"hevc_qsv", "hevc_vaapi"})
    monkeypatch.setattr("app.services.gpu_pool.devices_for_family", lambda fam: [])
    assert enc._probe_encoders()["hevc"] == "libx265"
    assert "hevc_qsv" not in tried and "hevc_vaapi" not in tried


def test_the_qsv_test_encode_uses_the_same_plumbing_as_a_real_job(monkeypatch):
    seen = []
    monkeypatch.setattr(
        enc.subprocess,
        "run",
        lambda cmd, **kw: seen.append(cmd) or subprocess.CompletedProcess(cmd, 0),
    )
    assert enc._test_encode("hevc_qsv", "/dev/dri/renderD128") is True
    cmd = seen[0]
    i = cmd.index("-init_hw_device")
    assert cmd[i : i + 4] == [
        "-init_hw_device",
        "vaapi=va:/dev/dri/renderD128",
        "-init_hw_device",
        "qsv=qs@va",
    ]
    assert "format=nv12,hwupload=extra_hw_frames=64" in cmd


def test_encoders_the_compress_args_cannot_drive_are_not_picked(monkeypatch):
    # AMF and AV1-on-QSV have no quality arguments in `_encoder_args`: they would encode at the
    # driver's default bitrate whatever the slider says, so software is the safe choice.
    listed = " hevc_amf h264_amf av1_qsv libx265 libx264 libsvtav1"
    tried = _fake_ffmpeg(monkeypatch, passing={"hevc_amf", "h264_amf", "av1_qsv"}, listed=listed)
    assert enc._probe_encoders() == {"h264": "libx264", "hevc": "libx265", "av1": "libsvtav1"}
    assert not [n for n in tried if n.endswith("_amf") or n == "av1_qsv"]


# ---- a failed test encode at startup is checked again later ----


def test_software_with_hardware_listed_is_worth_a_second_look(monkeypatch):
    _fake_ffmpeg(monkeypatch, passing=set())
    picked, retry = enc._probe()
    assert picked["hevc"] == "libx265" and retry is True


def test_nothing_to_retry_when_hardware_won_or_none_is_listed(monkeypatch):
    _fake_ffmpeg(monkeypatch, passing={"hevc_nvenc", "h264_nvenc"}, listed=" hevc_nvenc h264_nvenc")
    # av1 has no hardware encoder listed here, hevc and h264 got theirs
    assert enc._probe()[1] is False
    _fake_ffmpeg(monkeypatch, passing=set(), listed=" libx265 libx264 libsvtav1")
    assert enc._probe()[1] is False


def test_first_probe_schedules_a_recheck_only_when_one_could_help(monkeypatch):
    scheduled = []
    monkeypatch.setattr(enc, "_schedule_reprobe", scheduled.append)
    monkeypatch.setattr(enc, "_encoders", None)
    _fake_ffmpeg(monkeypatch, passing=set())
    enc._get_encoders()
    assert scheduled == [0]


def test_a_recheck_swaps_in_hardware_that_has_come_up_and_stops_when_done(monkeypatch):
    scheduled = []
    monkeypatch.setattr(enc, "_schedule_reprobe", scheduled.append)
    monkeypatch.setattr(
        enc, "_encoders", {"h264": "libx264", "hevc": "libx265", "av1": "libsvtav1"}
    )
    _fake_ffmpeg(monkeypatch, passing={"hevc_nvenc"})  # the driver is up, but H.264 still fails
    enc._reprobe(0)
    assert enc._encoders["hevc"] == "hevc_nvenc"
    assert scheduled == [1]  # H.264 still has nothing: one more look, then it stops
    enc._reprobe(len(enc._RETRY_DELAYS) - 1)
    assert scheduled == [1]


def test_a_recheck_never_downgrades_a_hardware_pick(monkeypatch):
    monkeypatch.setattr(enc, "_schedule_reprobe", lambda attempt: None)
    monkeypatch.setattr(
        enc, "_encoders", {"h264": "libx264", "hevc": "hevc_nvenc", "av1": "libsvtav1"}
    )
    _fake_ffmpeg(monkeypatch, passing={"h264_nvenc"})  # NVENC is busy for HEVC right now
    enc._reprobe(0)
    assert enc._encoders["hevc"] == "hevc_nvenc" and enc._encoders["h264"] == "h264_nvenc"
