import hashlib
import json
import os
import re
import subprocess
from pathlib import Path

import numpy as np
import pytest
from sqlalchemy.orm import sessionmaker

import app.services.compressor as c
from app.models.file import File
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services import compress_audio, media_length, retry_cpu, scanner
from app.services.audio_mix import normalize_language
from app.services.audio_tracks import TrackChange, apply_change, probe_tracks
from app.services.compressor import AudioOptions, _build_compress_cmd, _resolve_encoder
from app.services.gpu_pool import GPUDevice, is_hwaccel_failure


def _nvidia(index="0"):
    return GPUDevice(vendor="nvidia", index=index, label="card", family="nvenc")


def _amd(index="/dev/dri/renderD128"):
    return GPUDevice(vendor="amd", index=index, label="renderD128", family="vaapi")


def test_resolve_encoder_picks_by_codec():
    assert _resolve_encoder("h264") in (
        "h264_nvenc",
        "h264_qsv",
        "h264_amf",
        "h264_vaapi",
        "libx264",
    )
    assert _resolve_encoder("hevc") in (
        "hevc_nvenc",
        "hevc_qsv",
        "hevc_amf",
        "hevc_vaapi",
        "libx265",
    )


def test_build_cmd_nvenc_no_gpu_omits_device_pinning(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "h264_nvenc", "hevc": "hevc_nvenc"})

    cmd = _build_compress_cmd("/in.mp4", "/out.mp4", "hevc", 28, "medium", gpu=None)

    assert "-hwaccel_device" not in cmd
    assert "-gpu" not in cmd
    assert cmd[cmd.index("-hwaccel") + 1] == "cuda"


def test_build_cmd_nvenc_pins_device(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "h264_nvenc", "hevc": "hevc_nvenc"})

    cmd = _build_compress_cmd("/in.mp4", "/out.mp4", "hevc", 28, "medium", gpu=_nvidia("1"))

    assert cmd[cmd.index("-hwaccel_device") + 1] == "1"
    assert cmd[cmd.index("-gpu") + 1] == "1"
    assert cmd.index("-hwaccel_device") < cmd.index("-i")


def _intel_qsv(index="/dev/dri/renderD128"):
    return GPUDevice(vendor="intel", index=index, label="renderD128", family="qsv")


def test_encoder_args_qsv_translates_the_setting():
    from app.services.compressor import _encoder_args

    assert _encoder_args("hevc_qsv", "hevc", 35, "fast", None) == [
        "-c:v",
        "hevc_qsv",
        "-global_quality",
        "28",
        "-preset",
        "medium",
    ]


def test_encoder_args_vaapi_uses_cqp():
    from app.services.compressor import _encoder_args

    assert _encoder_args("hevc_vaapi", "hevc", 35, "slow", None) == [
        "-c:v",
        "hevc_vaapi",
        "-rc_mode",
        "CQP",
        "-qp",
        "29",
    ]


def test_build_cmd_vaapi_initialises_the_device_and_uploads_frames(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "h264_vaapi", "hevc": "hevc_vaapi"})

    cmd = _build_compress_cmd("/in.mp4", "/out.mp4", "hevc", 28, "medium", gpu=_amd())

    assert cmd[cmd.index("-init_hw_device") + 1] == "vaapi=va:/dev/dri/renderD128"
    assert cmd[cmd.index("-filter_hw_device") + 1] == "va"
    assert cmd.index("-init_hw_device") < cmd.index("-i")
    assert "-hwaccel" not in cmd and "-hwaccel_output_format" not in cmd
    assert cmd[cmd.index("-filter:v:0") + 1] == "format=nv12,hwupload"


def test_build_cmd_vaapi_uploads_after_scaling(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "h264_vaapi", "hevc": "hevc_vaapi"})

    cmd = _build_compress_cmd(
        "/in.mp4", "/out.mp4", "hevc", 28, "medium", gpu=_amd(), vf="scale=-2:720"
    )

    assert cmd[cmd.index("-filter:v:0") + 1] == "scale=-2:720,format=nv12,hwupload"


def test_build_cmd_qsv_initialises_the_device_and_uploads_frames(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "h264_qsv", "hevc": "hevc_qsv"})

    cmd = _build_compress_cmd("/in.mp4", "/out.mp4", "hevc", 35, "medium", gpu=_intel_qsv())

    i = cmd.index("-init_hw_device")
    assert cmd[i : i + 4] == [
        "-init_hw_device",
        "vaapi=va:/dev/dri/renderD128",
        "-init_hw_device",
        "qsv=qs@va",
    ]
    assert cmd[cmd.index("-filter_hw_device") + 1] == "qs"
    assert cmd.index("-init_hw_device") < cmd.index("-i")
    assert "-hwaccel" not in cmd
    assert cmd[cmd.index("-filter:v:0") + 1] == "format=nv12,hwupload=extra_hw_frames=64"
    assert cmd[cmd.index("-global_quality") + 1] == "28"


def test_build_cmd_vaapi_no_gpu_has_no_hardware_plumbing(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "h264_vaapi", "hevc": "hevc_vaapi"})

    cmd = _build_compress_cmd("/in.mp4", "/out.mp4", "hevc", 28, "medium", gpu=None)

    assert "-hwaccel" not in cmd and "-init_hw_device" not in cmd
    assert "-filter:v:0" not in cmd


def test_build_cmd_software_encoder_ignores_gpu_param(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "libx264", "hevc": "libx265"})

    cmd = _build_compress_cmd("/in.mp4", "/out.mp4", "hevc", 28, "medium", gpu=_nvidia())

    assert "-hwaccel" not in cmd
    assert "-gpu" not in cmd


def _seed_job(engine, tmp_path, n_files=1):
    Session = sessionmaker(bind=engine)
    db = Session()
    lib = Library(name="L", path=str(tmp_path))
    db.add(lib)
    db.commit()
    paths = []
    for i in range(n_files):
        p = tmp_path / f"v{i}.mp4"
        p.write_bytes(b"x")
        db.add(
            File(
                library_id=lib.id,
                path=str(p),
                filename=p.name,
                extension=".mp4",
                size=1,
                codec_name="av1",
            )
        )
        paths.append(str(p))
    db.commit()
    job = Job(type=JobType.COMPRESS, status=JobStatus.PENDING, library_id=lib.id)
    db.add(job)
    db.commit()
    job_id = job.id
    db.close()
    return job_id, paths


def test_run_compress_job_retries_on_hwaccel_failure_then_succeeds(engine, tmp_path, monkeypatch):
    import app.services.compressor as c
    import app.services.gpu_pool as gp

    job_id, paths = _seed_job(engine, tmp_path)
    monkeypatch.setattr(c, "SessionLocal", sessionmaker(bind=engine))

    dev_a = GPUDevice(vendor="nvidia", index="0", label="card0", family="nvenc")
    dev_b = GPUDevice(vendor="nvidia", index="1", label="card1", family="nvenc")
    monkeypatch.setattr(gp, "detect_gpus", lambda: [dev_a, dev_b])
    monkeypatch.setattr(c, "_resolve_encoder", lambda codec: "hevc_nvenc")

    calls = []

    def fake_compress_one(
        path,
        codec,
        crf,
        speed,
        job_id,
        progress_cb=None,
        keep_original=True,
        gpu=None,
        max_resolution=None,
        note_cb=None,
        audio=None,
        encoder=None,
    ):
        calls.append(gpu.index if gpu else None)
        if len(calls) == 1:
            return False, "Error initializing CUDA device: no CUDA-capable device", None, False
        return True, None, path, False

    monkeypatch.setattr(c, "_compress_one", fake_compress_one)
    monkeypatch.setattr(c, "_rescan_after_job", lambda *a, **k: None)

    c.run_compress_job(job_id, paths, "hevc", 28, "medium", keep_original=False)

    db = sessionmaker(bind=engine)()
    job = db.get(Job, job_id)
    assert job.status == JobStatus.COMPLETED
    assert job.processed_files == 1
    db.close()
    assert len(calls) == 2
    assert calls[0] != calls[1]


def test_compress_one_returns_the_four_part_result_when_cancelled_before_it_starts():
    from app.services.common import clear_cancel, request_cancel

    request_cancel(987654)
    try:
        assert c._compress_one("/nonexistent/a.mp4", "hevc", 28, "medium", 987654) == (
            False,
            "Cancelled",
            None,
            False,
        )
    finally:
        clear_cancel(987654)


def test_cancel_with_a_gpu_does_not_leak_its_slot_or_hang_the_job(engine, tmp_path, monkeypatch):
    import threading

    import app.services.compressor as c
    import app.services.gpu_pool as gp
    from app.services.common import request_cancel

    job_id, paths = _seed_job(engine, tmp_path, n_files=3)
    monkeypatch.setattr(c, "SessionLocal", sessionmaker(bind=engine))
    dev = GPUDevice(vendor="nvidia", index="0", label="card0", family="nvenc")
    monkeypatch.setattr(gp, "detect_gpus", lambda: [dev])
    monkeypatch.setattr(c, "_resolve_encoder", lambda codec: "hevc_nvenc")

    real_compress_one = c._compress_one
    calls = []

    def compress_one(path, codec, crf, speed, job_id, **kw):
        calls.append(path)
        if len(calls) == 1:
            request_cancel(job_id)
            return False, "Cancelled", None, False
        return real_compress_one(path, codec, crf, speed, job_id, **kw)

    monkeypatch.setattr(c, "_compress_one", compress_one)

    runner = threading.Thread(
        target=c.run_compress_job,
        args=(job_id, paths, "hevc", 28, "medium"),
        kwargs={"keep_original": False},
        daemon=True,
    )
    runner.start()
    runner.join(timeout=15)
    assert not runner.is_alive(), "the job hung after a cancel"

    db = sessionmaker(bind=engine)()
    assert db.get(Job, job_id).status == JobStatus.CANCELLED
    db.close()


def test_run_compress_job_scales_total_workers_by_gpu_count(engine, tmp_path, monkeypatch):
    import threading

    import app.services.compressor as c
    import app.services.gpu_pool as gp
    from app.models.settings import set_setting

    job_id, paths = _seed_job(engine, tmp_path, n_files=4)
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr(c, "SessionLocal", Session)

    seed_db = Session()
    set_setting(seed_db, "max_concurrent_transcodes", "2")
    seed_db.close()

    dev_a = GPUDevice(vendor="nvidia", index="0", label="card0", family="nvenc")
    dev_b = GPUDevice(vendor="nvidia", index="1", label="card1", family="nvenc")
    monkeypatch.setattr(gp, "detect_gpus", lambda: [dev_a, dev_b])
    monkeypatch.setattr(c, "_resolve_encoder", lambda codec: "hevc_nvenc")

    barrier = threading.Barrier(4, timeout=5)

    def fake_compress_one(
        path,
        codec,
        crf,
        speed,
        job_id,
        progress_cb=None,
        keep_original=True,
        gpu=None,
        max_resolution=None,
        note_cb=None,
        audio=None,
        encoder=None,
    ):
        barrier.wait()
        return True, None, path, False

    monkeypatch.setattr(c, "_compress_one", fake_compress_one)
    monkeypatch.setattr(c, "_rescan_after_job", lambda *a, **k: None)

    c.run_compress_job(job_id, paths, "hevc", 28, "medium", keep_original=False)

    db = Session()
    job = db.get(Job, job_id)
    assert job.status == JobStatus.COMPLETED
    assert job.processed_files == 4
    db.close()


def test_run_compress_job_zero_gpus_behaves_like_before(engine, tmp_path, monkeypatch):
    import app.services.compressor as c
    import app.services.gpu_pool as gp

    job_id, paths = _seed_job(engine, tmp_path)
    monkeypatch.setattr(c, "SessionLocal", sessionmaker(bind=engine))
    monkeypatch.setattr(gp, "detect_gpus", list)
    monkeypatch.setattr(c, "_resolve_encoder", lambda codec: "libx265")

    calls = []

    def fake_compress_one(
        path,
        codec,
        crf,
        speed,
        job_id,
        progress_cb=None,
        keep_original=True,
        gpu=None,
        max_resolution=None,
        note_cb=None,
        audio=None,
        encoder=None,
    ):
        calls.append(gpu)
        return True, None, path, False

    monkeypatch.setattr(c, "_compress_one", fake_compress_one)
    monkeypatch.setattr(c, "_rescan_after_job", lambda *a, **k: None)

    c.run_compress_job(job_id, paths, "hevc", 28, "medium", keep_original=False)

    assert calls == [None]


def _streams(*specs):
    return [
        {"index": s[0], "codec_type": s[1], "codec_name": s[2], "cover": s[3:] == ("cover",)}
        for s in specs
    ]


def test_build_cmd_maps_everything_and_re_encodes_only_the_picture(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "libx264", "hevc": "libx265"})

    cmd = _build_compress_cmd("/in.mkv", "/out.mkv", "hevc", 28, "medium")

    assert cmd[cmd.index("-map") + 1] == "0"
    assert cmd[cmd.index("-map_metadata") + 1] == "0"
    assert cmd[cmd.index("-map_chapters") + 1] == "0"
    assert cmd[cmd.index("-c") + 1] == "copy"
    assert cmd[cmd.index("-c:v:0") + 1] == "libx265"
    assert "-c:v" not in cmd


def test_build_cmd_scales_and_tags_only_the_encoded_video_streams(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "libx264", "hevc": "libx265"})

    cmd = _build_compress_cmd(
        "/in.mkv", "/out.mp4", "hevc", 28, "medium", vf="scale=-2:480", video_ordinals=[1]
    )

    assert cmd[cmd.index("-c:v:1") + 1] == "libx265"
    assert cmd[cmd.index("-filter:v:1") + 1] == "scale=-2:480"
    assert cmd[cmd.index("-tag:v:1") + 1] == "hvc1"
    assert "-vf" not in cmd and "-c:v:0" not in cmd


def test_plan_for_matroska_keeps_every_kind_of_stream_and_a_cover_copied():
    plan = c_plan(
        ".mkv",
        _streams(
            (0, "video", "hevc"),
            (1, "audio", "aac"),
            (2, "subtitle", "ass"),
            (3, "video", "mjpeg", "cover"),
            (4, "attachment", "ttf"),
        ),
    )

    assert plan.map_args == [a for i in range(5) for a in ("-map", f"0:{i}")]
    assert plan.video_ordinals == [0]
    assert plan.stream_args == [] and plan.notes == []


def test_plan_encodes_the_picture_even_when_a_cover_is_listed_first():
    plan = c_plan(".mkv", _streams((0, "video", "mjpeg", "cover"), (1, "video", "hevc")))

    assert plan.video_ordinals == [1]


def test_plan_for_matroska_names_the_data_streams_it_cannot_keep():
    streams = _streams((0, "video", "h264"), (1, "data", "bin_data"))
    streams[1]["tag"] = "gpmd"

    plan = c_plan(".mkv", streams)

    assert plan.map_args == ["-map", "0:0"]
    assert plan.notes == ["data stream 1 (gpmd) left out: it cannot be written to .mkv"]


def test_plan_for_mp4_names_a_timecode_track_the_muxer_has_nothing_to_rewrite_from():
    streams = _streams((0, "video", "h264"), (1, "data", None))
    streams[1]["tag"] = "tmcd"

    assert c_plan(".mp4", streams).notes == [
        "data stream 1 (tmcd) left out: it cannot be written to .mp4"
    ]
    streams[0]["tags"] = {"timecode": "01:00:00:00"}
    assert c_plan(".mp4", streams).notes == []


def test_plan_for_mp4_converts_text_subs_and_names_what_it_drops():
    plan = c_plan(
        ".mp4",
        _streams(
            (0, "video", "h264"),
            (1, "audio", "aac"),
            (2, "subtitle", "ass"),
            (3, "subtitle", "hdmv_pgs_subtitle"),
            (4, "attachment", "ttf"),
            (5, "video", "mjpeg", "cover"),
        ),
    )

    assert plan.map_args == ["-map", "0:0", "-map", "0:1", "-map", "0:2", "-map", "0:5"]
    assert plan.stream_args == ["-disposition:v:1", "attached_pic", "-c:s", "mov_text"]
    assert plan.video_ordinals == [0]
    assert len(plan.notes) == 3
    assert "ass" in plan.notes[0] and "styling is lost" in plan.notes[0]
    assert "hdmv_pgs_subtitle" in plan.notes[1] and ".mkv" in plan.notes[1]
    assert "attachment stream 4" in plan.notes[2]


def test_plan_for_mp4_keeps_telemetry_but_not_the_chapter_track_the_muxer_rewrites():
    streams = _streams((0, "video", "h264"), (1, "data", "bin_data"), (2, "data", "bin_data"))
    streams[1]["tag"] = "gpmd"
    streams[2]["chapter_track"] = True

    plan = c_plan(".mp4", streams)

    assert plan.map_args == ["-map", "0:0", "-map", "0:1"]
    assert plan.notes == []
    assert c_plan(".mkv", streams).notes == [
        "data stream 1 (gpmd) left out: it cannot be written to .mkv"
    ]


def test_plan_for_mp4_says_once_that_track_titles_cannot_be_kept_and_mkv_does_not():
    streams = _streams((0, "video", "h264"), (1, "audio", "aac"), (2, "audio", "aac"))
    streams[1]["titled"] = streams[2]["titled"] = True

    assert c_plan(".mp4", streams).notes == [
        "2 track title(s) cannot be kept in .mp4 (languages are kept)"
    ]
    assert c_plan(".mkv", streams).notes == []


def test_plan_without_stream_info_keeps_what_it_can_and_says_so_for_mp4():
    mp4 = c_plan(".mp4", None)
    mkv = c_plan(".mkv", None)

    assert mp4.map_args == ["-map", "0:v", "-map", "0:a?"] and len(mp4.notes) == 1
    assert mkv.map_args[-4:] == ["-map", "0:s?", "-map", "0:t?"] and mkv.notes == []
    assert mp4.video_ordinals == mkv.video_ordinals == [0]


def c_plan(ext, streams, audio=None, force_audio=False):
    from app.services.compressor import _plan_streams

    return _plan_streams(ext, streams, audio, force_audio)


def _ffprobe(path):
    import json
    import subprocess

    out = subprocess.run(
        [
            "ffprobe", "-v", "error", "-show_entries",
            "stream=index,codec_type,codec_name:stream_tags=language:stream_disposition=default",
            "-show_chapters", "-of", "json", path,
        ],
        capture_output=True, text=True, check=True,
    ).stdout  # fmt: skip
    return json.loads(out)


def _dual_audio_mkv(tmp_path):
    import subprocess

    srt = tmp_path / "a.srt"
    srt.write_text("1\n00:00:00,000 --> 00:00:01,000\nhi\n")
    font = tmp_path / "f.ttf"
    font.write_bytes(b"font")
    cover = tmp_path / "cover.jpg"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=64x64", "-frames:v", "1"]
        + [str(cover)],
        check=True,
    )
    meta = tmp_path / "ch.txt"
    meta.write_text(
        ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1000\ntitle=c1\n"
        "[CHAPTER]\nTIMEBASE=1/1000\nSTART=1000\nEND=2000\ntitle=c2\n"
    )
    out = tmp_path / "in.mkv"
    subprocess.run(
        [
            "ffmpeg", "-v", "error", "-y",
            "-f", "lavfi", "-i", "testsrc=d=2:s=320x240:r=24",
            "-f", "lavfi", "-i", "sine=d=2", "-f", "lavfi", "-i", "sine=f=600:d=2",
            "-i", str(srt), "-i", str(meta),
            "-map", "0", "-map", "1", "-map", "2", "-map", "3", "-map_chapters", "4",
            "-c:v", "libx264", "-c:a:0", "ac3", "-c:a:1", "aac", "-c:s", "srt",
            "-metadata:s:a:0", "language=jpn", "-metadata:s:a:1", "language=eng",
            "-disposition:a:1", "default", "-attach", str(cover), "-attach", str(font),
            "-metadata:s:t:0", "mimetype=image/jpeg",
            "-metadata:s:t:1", "mimetype=application/x-truetype-font",
            str(out),
        ],
        check=True,
    )  # fmt: skip
    return str(out)


def _run_cmd(c, src, dst, audio=None, **kw):
    import subprocess

    streams = c._probe_streams(src)
    plan = c._plan_streams(c.os.path.splitext(dst)[1], streams, audio)
    cmd = c._build_compress_cmd(
        src,
        dst,
        "hevc",
        35,
        "fast",
        map_args=plan.map_args,
        stream_args=plan.stream_args,
        video_ordinals=plan.video_ordinals,
        **kw,
    )
    subprocess.run(cmd, check=True, capture_output=True)


def test_compress_keeps_every_track_flag_font_and_chapter_of_a_dual_audio_mkv(
    tmp_path, monkeypatch
):
    import app.services.compressor as c
    from app.services.splice import software_encoder

    monkeypatch.setattr(c, "_resolve_encoder", software_encoder)
    src = _dual_audio_mkv(tmp_path)
    dst = str(tmp_path / "out.mkv")

    _run_cmd(c, src, dst, audio=AudioOptions(mode="copy"), vf="scale=-2:120")

    probed = _ffprobe(dst)
    kinds = [(s["codec_type"], s.get("codec_name")) for s in probed["streams"]]
    assert kinds == [
        ("video", "hevc"),
        ("audio", "ac3"),
        ("audio", "aac"),
        ("subtitle", "subrip"),
        ("video", "mjpeg"),
        ("attachment", "ttf"),
    ]
    langs = [
        s.get("tags", {}).get("language") for s in probed["streams"] if s["codec_type"] == "audio"
    ]
    assert langs == ["jpn", "eng"]
    defaults = [
        s["disposition"]["default"] for s in probed["streams"] if s["codec_type"] == "audio"
    ]
    assert defaults == [0, 1]
    assert [ch["tags"]["title"] for ch in probed["chapters"]] == ["c1", "c2"]


def test_compress_to_mp4_converts_text_subs_and_leaves_out_what_mp4_cannot_hold(
    tmp_path, monkeypatch
):
    import app.services.compressor as c
    from app.services.splice import software_encoder

    monkeypatch.setattr(c, "_resolve_encoder", software_encoder)
    src = _dual_audio_mkv(tmp_path)
    dst = str(tmp_path / "out.mp4")

    _run_cmd(c, src, dst, audio=AudioOptions(mode="copy"))

    kinds = [(s["codec_type"], s.get("codec_name")) for s in _ffprobe(dst)["streams"]]
    assert kinds[0] == ("video", "hevc")
    assert [k for k in kinds if k[0] == "audio"] == [("audio", "ac3"), ("audio", "aac")]
    assert ("subtitle", "mov_text") in kinds
    assert all(k[0] != "attachment" for k in kinds)


def _audio(index, codec, channels=2, kbps=None):
    return {
        "index": index,
        "codec_type": "audio",
        "codec_name": codec,
        "cover": False,
        "channels": channels,
        "bit_rate": kbps * 1000 if kbps else None,
    }


def _aplan(streams, **opts):
    video = {"index": 0, "codec_type": "video", "codec_name": "h264", "cover": False}
    return c_plan(".mkv", [video, *streams], AudioOptions(**opts))


def test_audio_auto_copies_what_the_browser_plays_and_converts_the_rest_per_track():
    plan = _aplan([_audio(1, "aac", 2, 128), _audio(2, "ac3", 6, 640), _audio(3, "mp3", 2, 192)])

    assert _no_stats(plan.stream_args) == ["-c:a:1", "aac", "-b:a:1", "384k"]
    assert plan.info == ["audio stream 2 (ac3, 6 ch) re-encoded to AAC 384k"]


def test_audio_copy_never_touches_audio_even_when_the_browser_cannot_play_it():
    plan = _aplan([_audio(1, "eac3", 6, 640)], mode="copy")

    assert plan.stream_args == [] and plan.info == []


def test_audio_reencode_converts_every_track_but_never_up_converts():
    plan = _aplan(
        [_audio(1, "ac3", 2, 192), _audio(2, "aac", 2, 96), _audio(3, "aac", 2, 160)],
        mode="reencode",
        quality="high",
    )

    assert _no_stats(plan.stream_args) == ["-c:a:0", "aac", "-b:a:0", "192k"]


def test_audio_reencode_can_fold_surround_to_stereo_and_lowers_the_rate_with_it():
    plan = _aplan([_audio(1, "dts", 6, 1509)], mode="reencode", quality="medium", stereo=True)

    assert _no_stats(plan.stream_args) == ["-c:a:0", "aac", "-b:a:0", "192k", "-ac:a:0", "2"]


def test_audio_reencode_of_lossless_has_no_source_rate_to_stay_under():
    plan = _aplan([_audio(1, "flac", 2, 900)], mode="reencode", quality="low")

    assert _no_stats(plan.stream_args) == ["-c:a:0", "aac", "-b:a:0", "128k"]


def test_a_container_change_converts_every_track_whatever_the_mode():
    plan = c_plan(
        ".mkv",
        [_streams((0, "video", "h264"))[0], _audio(1, "aac", 2, 128)],
        None,
        True,
    )

    assert _no_stats(plan.stream_args) == [
        "-c:a:0",
        "aac",
        "-b:a:0",
        "128k",
    ]


def test_unreadable_streams_only_convert_audio_on_an_explicit_reencode():
    assert c_plan(".mkv", None, AudioOptions(mode="auto")).audio_kbps is None
    assert c_plan(".mkv", None, AudioOptions(mode="reencode", quality="high")).audio_kbps == 256
    assert c_plan(".mkv", None, None, True).audio_kbps == 192


def test_build_cmd_converts_all_audio_by_default_only_when_given_a_rate(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "libx264", "hevc": "libx265"})

    plain = _build_compress_cmd("/i.mkv", "/o.mkv", "hevc", 28, "fast")
    assert plain[plain.index("-c:a") + 1] == "copy"
    cmd = _build_compress_cmd("/i.mkv", "/o.mkv", "hevc", 28, "fast", audio_kbps=256)
    assert cmd[cmd.index("-c:a") + 1 : cmd.index("-c:a") + 4] == ["aac", "-b:a", "256k"]


def _mixed_audio_mkv(tmp_path):
    import subprocess

    srt = tmp_path / "a.srt"
    srt.write_text("1\n00:00:00,000 --> 00:00:01,000\nhi\n")
    out = tmp_path / "mixed.mkv"
    subprocess.run(
        [
            "ffmpeg", "-v", "error", "-y",
            "-f", "lavfi", "-i", "testsrc=d=2:s=320x240:r=24",
            "-f", "lavfi", "-i", "sine=d=2", "-f", "lavfi", "-i", "sine=f=600:d=2",
            "-i", str(srt),
            "-map", "0", "-map", "1", "-map", "2", "-map", "3",
            "-c:v", "libx264", "-c:a:0", "aac", "-b:a:0", "128k", "-ac:a:0", "2",
            "-c:a:1", "ac3", "-b:a:1", "384k", "-ac:a:1", "6", "-c:s", "srt",
            "-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=jpn",
            "-metadata:s:a:1", "title=Surround", "-disposition:a:0", "default", str(out),
        ],
        check=True,
    )  # fmt: skip
    return str(out)


def _audio_info(path):
    import json
    import subprocess

    out = subprocess.run(
        [
            "ffprobe", "-v", "error", "-select_streams", "a", "-show_entries",
            "stream=codec_name,channels,bit_rate:stream_tags=language,title"
            ":stream_disposition=default",
            "-of", "json", path,
        ],
        capture_output=True, text=True, check=True,
    ).stdout  # fmt: skip
    return json.loads(out)["streams"]


def test_auto_converts_only_the_ac3_track_and_keeps_both_languages_and_the_default(
    tmp_path, monkeypatch
):
    import app.services.compressor as c
    from app.services.splice import software_encoder

    monkeypatch.setattr(c, "_resolve_encoder", software_encoder)
    src = _mixed_audio_mkv(tmp_path)
    dst = str(tmp_path / "out.mkv")

    _run_cmd(c, src, dst, audio=AudioOptions())

    first, second = _audio_info(dst)
    assert (first["codec_name"], first["channels"]) == ("aac", 2)
    assert (second["codec_name"], second["channels"]) == ("aac", 6)
    assert (first["tags"]["language"], second["tags"]["language"]) == ("eng", "jpn")
    assert second["tags"]["title"] == "Surround"
    assert (first["disposition"]["default"], second["disposition"]["default"]) == (1, 0)


def test_reencode_stereo_folds_the_surround_track_and_keeps_the_stereo_one(tmp_path, monkeypatch):
    import app.services.compressor as c
    from app.services.splice import software_encoder

    monkeypatch.setattr(c, "_resolve_encoder", software_encoder)
    src = _mixed_audio_mkv(tmp_path)
    dst = str(tmp_path / "out.mkv")

    _run_cmd(c, src, dst, audio=AudioOptions(mode="reencode", quality="high", stereo=True))

    first, second = _audio_info(dst)
    assert first["channels"] == 2 and second["channels"] == 2
    assert second["tags"]["language"] == "jpn"


def test_audio_options_lists_modes_qualities_and_the_codecs_auto_leaves_alone(client):
    body = client.get("/api/compress/audio-options").json()

    assert body["modes"] == ["auto", "copy", "reencode"]
    assert body["qualities"] == [
        {"id": "low", "kbps": 128},
        {"id": "medium", "kbps": 192},
        {"id": "high", "kbps": 256},
    ]
    assert "aac" in body["web_safe_codecs"] and "ac3" not in body["web_safe_codecs"]


def test_start_rejects_an_unknown_audio_mode_or_quality(client):
    for bad in ({"audio_mode": "loud"}, {"audio_quality": "ultra"}):
        r = client.post("/api/compress/start", json={"file_ids": [1], **bad})
        assert r.status_code == 422, bad


def _no_stats(args):
    out, skip = [], False
    for a in args:
        if skip:
            skip = False
        elif a.startswith("-metadata:s:"):
            skip = True
        else:
            out.append(a)
    return out


def test_a_converted_track_and_the_encoded_picture_drop_their_old_statistics_tags():
    plan = _aplan([_audio(1, "ac3", 6, 640), _audio(2, "aac", 2, 128)])

    cleared = [a for a in plan.stream_args if a.startswith("-metadata:s:")]
    assert set(cleared) == {"-metadata:s:a:0"}
    assert "BPS=" in plan.stream_args and "NUMBER_OF_BYTES=" in plan.stream_args

    cmd = _build_compress_cmd("/i.mkv", "/o.mkv", "hevc", 28, "fast", video_ordinals=[0])
    assert cmd[cmd.index("-metadata:s:v:0") + 1] == "BPS="


def test_the_old_bitrate_tag_does_not_survive_a_conversion_but_a_copied_track_keeps_its_own(
    tmp_path, monkeypatch
):
    import json
    import subprocess

    import app.services.compressor as c
    from app.services.splice import software_encoder

    monkeypatch.setattr(c, "_resolve_encoder", software_encoder)
    base = _mixed_audio_mkv(tmp_path)
    src = str(tmp_path / "tagged.mkv")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", base, "-map", "0", "-c", "copy",
         "-metadata:s:a:0", "BPS=128000", "-metadata:s:a:1", "BPS=640000", src],
        check=True,
    )  # fmt: skip
    dst = str(tmp_path / "out.mkv")

    _run_cmd(c, src, dst, audio=AudioOptions())

    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream_tags=BPS",
         "-of", "json", dst],
        capture_output=True, text=True, check=True,
    ).stdout  # fmt: skip
    tags = [s.get("tags", {}) for s in json.loads(out)["streams"]]
    assert tags[0].get("BPS") == "128000"
    assert "BPS" not in tags[1]


class _Completed:
    stdout = ""

    def __init__(self, *a, **k):
        pass


class _FailingPopen:
    returncode = 1

    def __init__(self, *a, **k):
        self.stdout = self

    def readline(self):
        return ""

    def wait(self):
        return 1

    def kill(self):
        pass


def _stub_failing_run(monkeypatch, stderr: str):
    monkeypatch.setattr(c, "_probe_streams", lambda p: None)
    monkeypatch.setattr(c.subprocess, "run", lambda *a, **k: _Completed())
    monkeypatch.setattr(c.subprocess, "Popen", _FailingPopen)
    monkeypatch.setattr(c, "_read_and_remove", lambda p: stderr)


def test_compress_one_reports_a_gpu_failure(monkeypatch, tmp_path):
    src = tmp_path / "a.mkv"
    src.write_bytes(b"x")
    _stub_failing_run(monkeypatch, "CUDA error: no device")
    ok, err, _final, gpu_failed = c._compress_one(
        str(src), "h264", 23, "medium", 1, encoder="h264_nvenc"
    )
    assert not ok and gpu_failed and err.startswith("GPU encode failed")


def test_compress_one_does_not_flag_a_software_failure(monkeypatch, tmp_path):
    src = tmp_path / "a.mkv"
    src.write_bytes(b"x")
    _stub_failing_run(monkeypatch, "Invalid argument")
    ok, err, _final, gpu_failed = c._compress_one(
        str(src), "h264", 23, "medium", 1, encoder="libx264"
    )
    assert not ok and gpu_failed is False and not err.startswith("GPU encode failed")


def test_build_cmd_uses_the_passed_encoder():
    cmd = _build_compress_cmd("in.mkv", "out.mkv", "h264", 23, "medium", encoder="libx264")
    assert "libx264" in cmd and "h264_nvenc" not in cmd


def test_a_popen_failure_on_the_hardware_path_is_marked(monkeypatch, tmp_path):
    class _ExplodingPopen:
        def __init__(self, *a, **k):
            raise OSError("cannot open /dev/nvidia0")

    src = tmp_path / "a.mkv"
    src.write_bytes(b"x")
    monkeypatch.setattr(c, "_probe_streams", lambda p: None)
    monkeypatch.setattr(c.subprocess, "run", lambda *a, **k: _Completed())
    monkeypatch.setattr(c.subprocess, "Popen", _ExplodingPopen)
    ok, err, _final, gpu_failed = c._compress_one(
        str(src), "h264", 23, "medium", 1, encoder="h264_nvenc"
    )
    assert not ok and gpu_failed and err.startswith("GPU encode failed")


def test_a_popen_failure_on_the_software_path_is_not_marked(monkeypatch, tmp_path):
    class _ExplodingPopen:
        def __init__(self, *a, **k):
            raise OSError("no such binary")

    src = tmp_path / "a.mkv"
    src.write_bytes(b"x")
    monkeypatch.setattr(c, "_probe_streams", lambda p: None)
    monkeypatch.setattr(c.subprocess, "run", lambda *a, **k: _Completed())
    monkeypatch.setattr(c.subprocess, "Popen", _ExplodingPopen)
    ok, err, _final, gpu_failed = c._compress_one(
        str(src), "h264", 23, "medium", 1, encoder="libx264"
    )
    assert not ok and gpu_failed is False and not err.startswith("GPU encode failed")


def test_a_file_that_raises_fails_alone_and_the_job_still_finishes(engine, tmp_path, monkeypatch):
    import app.services.compressor as c

    job_id, paths = _seed_job(engine, tmp_path, n_files=3)
    monkeypatch.setattr(c, "SessionLocal", sessionmaker(bind=engine))
    monkeypatch.setattr(c, "_resolve_encoder", lambda codec: "libx265")
    monkeypatch.setattr(c, "_rescan_after_job", lambda *a, **k: None)

    def compress_one(path, *a, **k):
        if path == paths[0]:
            raise RuntimeError("boom")
        return True, None, path, False

    monkeypatch.setattr(c, "_compress_one", compress_one)

    c.run_compress_job(job_id, paths, "hevc", 28, "medium", keep_original=False)

    db = sessionmaker(bind=engine)()
    job = db.get(Job, job_id)
    assert job.status == JobStatus.COMPLETED
    assert job.processed_files == 3
    assert "1 file(s) failed: v0.mp4: boom" in (job.error or "")
    db.close()


def test_native_quality_never_reaches_zero_which_means_unset():
    from app.services.compressor import _encoder_args

    assert _encoder_args("hevc_qsv", "hevc", 0, "medium", None)[3] == "1"
    assert _encoder_args("hevc_vaapi", "hevc", 0, "medium", None)[5] == "1"


def test_probe_streams_marks_a_ten_bit_picture(monkeypatch):
    import json
    import subprocess

    import app.services.compressor as c

    out = json.dumps(
        {
            "streams": [
                {"index": 0, "codec_type": "video", "codec_name": "hevc", "pix_fmt": "yuv420p10le"},
                {"index": 1, "codec_type": "video", "codec_name": "h264", "pix_fmt": "yuv420p"},
                {"index": 2, "codec_type": "audio", "codec_name": "aac"},
            ]
        }
    )
    monkeypatch.setattr(
        c.subprocess, "run", lambda *a, **k: subprocess.CompletedProcess(a, 0, stdout=out)
    )

    streams = c._probe_streams("/in.mkv")

    assert [s["ten_bit"] for s in streams] == [True, False, False]


def test_has_ten_bit_video_ignores_covers_and_unreadable_files():
    from app.services.compressor import _has_ten_bit_video

    picture = {"codec_type": "video", "cover": False, "ten_bit": False}
    cover10 = {"codec_type": "video", "cover": True, "ten_bit": True}
    assert not _has_ten_bit_video([picture, cover10])
    assert _has_ten_bit_video([{**picture, "ten_bit": True}])
    assert not _has_ten_bit_video(None)


def test_build_cmd_uploads_p010_for_a_ten_bit_source_on_qsv_and_vaapi(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "h264_qsv", "hevc": "hevc_qsv"})
    cmd = _build_compress_cmd(
        "/in.mkv", "/out.mkv", "hevc", 35, "medium", gpu=_intel_qsv(), ten_bit=True
    )
    assert cmd[cmd.index("-filter:v:0") + 1] == "format=p010,hwupload=extra_hw_frames=64"

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "h264_vaapi", "hevc": "hevc_vaapi"})
    cmd = _build_compress_cmd("/in.mkv", "/out.mkv", "hevc", 28, "medium", gpu=_amd(), ten_bit=True)
    assert cmd[cmd.index("-filter:v:0") + 1] == "format=p010,hwupload"


def test_build_cmd_stays_eight_bit_for_a_h264_target_or_an_eight_bit_source(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "h264_qsv", "hevc": "hevc_qsv"})
    cmd = _build_compress_cmd(
        "/in.mkv", "/out.mkv", "h264", 23, "medium", gpu=_intel_qsv(), ten_bit=True
    )
    assert "p010" not in cmd[cmd.index("-filter:v:0") + 1]
    cmd = _build_compress_cmd("/in.mkv", "/out.mkv", "hevc", 35, "medium", gpu=_intel_qsv())
    assert "nv12" in cmd[cmd.index("-filter:v:0") + 1]


def _clip(path, size, pix_fmt="yuv420p"):
    import subprocess

    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=size={size}:rate=10:d=1"]
        + ["-vf", f"format={pix_fmt}", "-c:v", "ffv1", str(path)],
        check=True,
    )
    return str(path)


def _picture(path):
    import subprocess

    return subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries"]
        + ["stream=width,height,pix_fmt", "-of", "csv=p=0", path],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()


@pytest.mark.parametrize("codec, encoder", [("h264", "libx264"), ("hevc", "libx265")])
@pytest.mark.parametrize(
    "size, pix_fmt, expected",
    [
        ("722x405", "yuv420p", "722,404,yuv420p"),
        ("721x404", "yuv420p", "720,404,yuv420p"),
        ("721x405", "yuv420p10le", "720,404,yuv420p10le"),
        ("722x405", "yuv422p", "722,405,yuv422p"),
        ("721x405", "yuv444p", "721,405,yuv444p"),
    ],
)
def test_compress_handles_an_odd_sized_source(tmp_path, codec, encoder, size, pix_fmt, expected):
    src = _clip(tmp_path / "in.mkv", size, pix_fmt)
    notes = []

    ok, err, final, _ = c._compress_one(
        src,
        codec,
        35,
        "fast",
        1,
        keep_original=False,
        encoder=encoder,
        note_cb=lambda level, msg: notes.append((level, msg)),
    )

    assert ok, err
    assert _picture(final) == expected
    assert any(level == "warning" and size in msg for level, msg in notes)


@pytest.mark.parametrize(
    "encoder, gpu, expected",
    [
        ("hevc_nvenc", _nvidia(), "crop=iw:ih:0:0"),
        (
            "hevc_vaapi",
            _amd(),
            "crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0,format=nv12,hwupload",
        ),
        (
            "hevc_qsv",
            _intel_qsv(),
            "crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0,format=nv12,hwupload=extra_hw_frames=64",
        ),
    ],
)
def test_build_cmd_crops_an_odd_source_before_a_hevc_hardware_encoder(encoder, gpu, expected):
    cmd = _build_compress_cmd(
        "/in.mkv", "/out.mkv", "hevc", 28, "medium", gpu=gpu, encoder=encoder, odd_size=True
    )

    assert cmd[cmd.index("-filter:v:0") + 1] == expected
    assert "-hwaccel_output_format" not in cmd


@pytest.mark.parametrize("encoder", ["h264_nvenc", "hevc_nvenc"])
def test_build_cmd_decodes_an_odd_source_on_the_cpu_for_nvenc(encoder):
    cmd = _build_compress_cmd(
        "/in.mkv",
        "/out.mkv",
        "hevc",
        28,
        "medium",
        gpu=_nvidia(),
        encoder=encoder,
        odd_size=True,
    )

    assert "-hwaccel" not in cmd and "-hwaccel_device" not in cmd
    assert cmd[cmd.index("-gpu") + 1] == "0"


@pytest.mark.parametrize("encoder", ["h264_vaapi", "libsvtav1"])
def test_build_cmd_leaves_an_odd_source_alone_for_an_encoder_that_writes_it(encoder):
    args = ("/in.mkv", "/out.mkv", "h264", 23, "medium")

    odd = _build_compress_cmd(*args, encoder=encoder, odd_size=True)

    assert odd == _build_compress_cmd(*args, encoder=encoder)


def test_build_cmd_needs_no_crop_when_it_already_scales():
    cmd = _build_compress_cmd(
        "/in.mkv",
        "/out.mkv",
        "h264",
        23,
        "medium",
        encoder="libx264",
        vf="scale=-2:480",
        odd_size=True,
    )

    assert cmd[cmd.index("-filter:v:0") + 1] == "scale=-2:480"


@pytest.mark.parametrize(
    ("vf", "expected"),
    [(None, "format=yuv420p"), ("scale=-2:480", "scale=-2:480,format=yuv420p")],
)
def test_build_cmd_converts_a_ten_bit_source_to_8_bit_for_h264_nvenc(vf, expected):
    cmd = _build_compress_cmd(
        "/in.mkv", "/out.mkv", "h264", 23, "medium", encoder="h264_nvenc", vf=vf, ten_bit=True
    )

    assert cmd[cmd.index("-filter:v:0") + 1] == expected
    assert "-hwaccel_output_format" not in cmd


def test_build_cmd_keeps_a_ten_bit_source_deep_for_hevc_nvenc():
    args = ("/in.mkv", "/out.mkv", "hevc", 23, "medium")

    deep = _build_compress_cmd(*args, encoder="hevc_nvenc", ten_bit=True)

    assert deep == _build_compress_cmd(*args, encoder="hevc_nvenc")


# Combine audio tracks.


def _voices(folder, *languages, name="voices.mkv", codec="aac", seconds=3, sources=(), extra=()):
    """A picture plus one tone per language ("" for untagged), the first track the default.
    `sources` replaces the tones with lavfi inputs of its own."""
    path = folder / name
    args = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i"]
    args += [f"testsrc=d={seconds}:s=160x120:r=10"]
    for n in range(len(languages)):
        tone = ("-f", "lavfi", "-i", f"sine=f={440 * (n + 1)}:r=48000:d={seconds}")
        args += sources[n] if sources else tone
    args += [a for n in range(len(languages) + 1) for a in ("-map", str(n))]
    args += ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", codec]
    for n, language in enumerate(languages):
        args += [f"-metadata:s:a:{n}", f"language={language}"]
        args += [f"-disposition:a:{n}", "default" if n == 0 else "0"]
    subprocess.run([*args, *extra, str(path)], check=True, capture_output=True)
    return str(path)


def _wave(expr, seconds=3):
    return ("-f", "lavfi", "-i", f"aevalsrc={expr}:s=48000:d={seconds}")


def _compress(path, audio):
    notes = []
    ok, err, final, gpu_failed = c._compress_one(
        path,
        "h264",
        35,
        "ultrafast",
        1,
        keep_original=False,
        encoder="libx264",
        audio=audio,
        note_cb=lambda level, message: notes.append(message),
    )
    assert not gpu_failed
    return ok, err, final, notes


def _decoded(path, channels, track=0):
    """Audio track `track` as floats, one column per channel."""
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-map", f"0:a:{track}", "-f", "f32le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, channels)


def _tone_level(samples, freq, rate=48000):
    t = np.arange(len(samples)) / rate
    return 2 * abs(np.dot(samples, np.exp(-2j * np.pi * freq * t))) / len(samples)


def _record_commands(monkeypatch):
    real, commands = c._build_compress_cmd, []

    def recorded(*args, **kwargs):
        commands.append(real(*args, **kwargs))
        return commands[-1]

    monkeypatch.setattr(c, "_build_compress_cmd", recorded)
    return commands


def _digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def _refused(path, match):
    digest = _digest(path)
    before = sorted(os.listdir(os.path.dirname(path)))

    ok, err, final, _ = _compress(path, AudioOptions(combine=True))

    assert not ok and final is None
    assert match in err, err
    assert _digest(path) == digest
    assert sorted(os.listdir(os.path.dirname(path))) == before


@pytest.mark.parametrize("languages", [("kor", "kor", "kor"), ("", ""), ("deu", "ger")])
def test_tracks_in_one_language_come_out_as_one(tmp_path, languages):
    src = _voices(tmp_path, *languages)

    ok, err, final, _ = _compress(src, AudioOptions(combine=True))

    assert ok, err
    (track,) = probe_tracks(final)
    assert track.language == normalize_language(languages[0])
    assert (track.codec, track.default, track.title) == ("aac", True, None)
    heard = _decoded(final, track.channels)[:, 0]
    for n in range(len(languages)):
        assert _tone_level(heard, 440 * (n + 1)) > 0.05, n


@pytest.mark.parametrize("languages", [("jpn", "eng"), ("", "eng")])
def test_tracks_in_different_languages_are_kept_and_the_log_says_why(tmp_path, languages):
    src = _voices(tmp_path, *languages)

    ok, err, final, notes = _compress(src, AudioOptions(combine=True))

    assert ok, err
    assert [t.language for t in probe_tracks(final)] == list(languages)
    assert "not combined: tracks differ in language" in notes


def test_a_file_with_one_track_is_left_to_the_audio_mode(tmp_path, monkeypatch):
    src = _voices(tmp_path, "jpn", codec="ac3")
    commands = _record_commands(monkeypatch)

    ok, err, final, notes = _compress(src, AudioOptions(combine=True))

    assert ok, err
    assert "-filter_complex" not in commands[0]
    assert [t.codec for t in probe_tracks(final)] == ["aac"]
    assert not any("combine" in note for note in notes)


def test_copy_still_encodes_the_combined_track_and_copies_the_ones_it_leaves(tmp_path):
    same = _voices(tmp_path, "kor", "kor", name="same.mkv", codec="ac3")
    mixed = _voices(tmp_path, "jpn", "eng", name="mixed.mkv", codec="ac3")
    copy = AudioOptions(mode="copy", combine=True)

    for src in (same, mixed):
        ok, err, _, _ = _compress(src, copy)
        assert ok, err

    assert [t.codec for t in probe_tracks(same)] == ["aac"]
    assert [t.codec for t in probe_tracks(mixed)] == ["ac3", "ac3"]


@pytest.mark.parametrize(
    ("audio", "channels", "bitrate"),
    [
        (AudioOptions(combine=True), 6, "384k"),
        (AudioOptions(quality="low", combine=True), 6, "256k"),
        (AudioOptions(stereo=True, combine=True), 2, "192k"),
        (AudioOptions(quality="high", stereo=True, combine=True), 2, "256k"),
        # Copy hides the surround and quality choices, so neither applies.
        (AudioOptions(mode="copy", quality="low", stereo=True, combine=True), 6, "384k"),
    ],
)
def test_the_combined_track_follows_the_quality_and_stereo_picks(
    tmp_path, monkeypatch, audio, channels, bitrate
):
    surround = _wave("'" + "|".join(["0.1*sin(2*PI*440*t)"] * 6) + "':c=5.1")
    src = _voices(tmp_path, "jpn", "jpn", sources=(surround, surround))
    commands = _record_commands(monkeypatch)

    ok, err, final, _ = _compress(src, audio)

    assert ok, err
    assert [t.channels for t in probe_tracks(final)] == [channels]
    assert commands[0][commands[0].index("-b:a:0") + 1] == bitrate


def test_a_loud_combined_track_folded_to_stereo_does_not_clip(tmp_path):
    loud = _wave("'" + "|".join(["0.9*sin(2*PI*440*t)"] * 6) + "':c=5.1")
    src = _voices(tmp_path, "jpn", "jpn", codec="flac", sources=(loud, loud))

    ok, err, final, _ = _compress(src, AudioOptions(stereo=True, combine=True))

    assert ok, err
    # Past the limiter's attack: a clipped sine grows odd harmonics, a turned-down one does not.
    heard = _decoded(final, 2)[4800:-4800, 0]
    assert _tone_level(heard, 440) == pytest.approx(1, abs=0.05)
    assert _tone_level(heard, 1320) < 0.01


def test_lossless_tracks_in_matroska_combine_losslessly(tmp_path):
    src = _voices(tmp_path, "jpn", "jpn", codec="flac")

    ok, err, final, _ = _compress(src, AudioOptions(combine=True))

    assert ok, err
    assert [t.codec for t in probe_tracks(final)] == ["flac"]


@pytest.mark.parametrize(("name", "out"), [("a.mp4", ".mp4"), ("a.mov", ".mov"), ("a.avi", ".mkv")])
def test_the_combined_track_keeps_its_language_in_every_container(tmp_path, name, out):
    # QuickTime writes French as `fra`, and drops `fre` without a word.
    codec = "mp3" if name.endswith(".avi") else "aac"
    language = "eng" if name.endswith(".avi") else "fra"
    src = _voices(tmp_path, language, language, name=name, codec=codec)
    if name.endswith(".avi"):
        languages = [t.language for t in probe_tracks(src)]
        assert len(languages) == 2  # AVI holds no language tag, so both read as untagged

    ok, err, final, _ = _compress(src, AudioOptions(combine=True))

    assert ok, err
    assert final.endswith(out)
    (track,) = probe_tracks(final)
    assert track.language == ("" if name.endswith(".avi") else "fre")


def test_combining_keeps_the_other_streams_and_drops_the_old_statistics(tmp_path):
    src = _dual_audio_mkv(tmp_path)
    same = str(tmp_path / "same.mkv")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", src, "-map", "0", "-c", "copy"]
        + ["-metadata:s:a:0", "language=eng", "-metadata:s:a:0", "BPS=640000", same],
        check=True,
    )

    def others(path):
        # A cover is attached again after the fonts, so the order may differ.
        return sorted(
            (s["codec_type"], s.get("tags", {}).get("language") or "")
            for s in _ffprobe(path)["streams"]
            if s["codec_type"] != "audio"
        )

    before, chapters = others(same), _ffprobe(same)["chapters"]

    ok, err, final, notes = _compress(same, AudioOptions(combine=True))

    assert ok, err
    assert others(final) == before
    assert len(_ffprobe(final)["chapters"]) == len(chapters)
    assert len(probe_tracks(final)) == 1
    stats = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream_tags=BPS"]
        + ["-of", "csv=p=0", final],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    assert stats == ""
    assert "2 audio tracks combined into one AAC 192k track" in notes


def test_each_mixed_track_has_an_input_of_its_own_and_ac3_is_read_without_drc(
    tmp_path, monkeypatch
):
    src = _voices(tmp_path, "jpn", "jpn", "jpn", codec="ac3", extra=["-c:a:2", "aac"])
    commands = _record_commands(monkeypatch)

    ok, err, _, _ = _compress(src, AudioOptions(combine=True))

    assert ok, err
    (cmd,) = commands
    inputs = [i for i, arg in enumerate(cmd) if arg == "-i"]
    assert [cmd[i - 2 : i] == ["-drc_scale", "0"] for i in inputs] == [False, True, True, False]
    assert cmd[cmd.index("-max_error_rate") + 1] == "0.01"


def test_a_combined_layer_that_starts_late_stays_late(tmp_path):
    late = ("-itsoffset", "2.5", "-f", "lavfi", "-i", "sine=f=880:r=48000:d=2")
    src = _voices(tmp_path, "jpn", "jpn", seconds=6, sources=(_wave("0", 6), late))

    ok, err, final, _ = _compress(src, AudioOptions(combine=True))

    assert ok, err
    heard = np.flatnonzero(np.abs(_decoded(final, 1)[:, 0]) > 0.05)
    assert heard[0] / 48000 == pytest.approx(2.5, abs=0.01)


def test_combine_refuses_a_track_starting_over_a_minute_late(tmp_path, monkeypatch):
    late = ("-itsoffset", "150", "-f", "lavfi", "-i", "sine=f=880:r=48000:d=2")
    src = _voices(tmp_path, "jpn", "jpn", seconds=155, sources=(_wave("0", 155), late))
    monkeypatch.setattr(c, "_build_compress_cmd", lambda *a, **k: pytest.fail("ffmpeg was run"))

    _refused(src, "Audio track 2 starts 2 minutes into the file")


def test_combine_refuses_a_layer_that_cannot_be_decoded(tmp_path):
    src = _voices(tmp_path, "jpn", "jpn")
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:1", "-show_entries", "packet=pos,size"]
        + ["-of", "json", src],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    data = bytearray(Path(src).read_bytes())
    for packet in json.loads(out)["packets"][::2]:
        start, size = int(packet["pos"]) + 8, int(packet["size"]) - 8
        data[start : start + size] = hashlib.shake_256(bytes(str(start), "ascii")).digest(size)
    Path(src).write_bytes(data)

    _refused(src, "could not be decoded cleanly")


def test_a_short_mix_never_replaces_the_file(tmp_path, monkeypatch):
    src = _voices(tmp_path, "jpn", "jpn")
    real = compress_audio.mix_filter

    def short(inputs, out, codec, **kwargs):
        return real(inputs, out, codec, **kwargs).replace(f"[{out}]", f",atrim=end=1[{out}]")

    monkeypatch.setattr(compress_audio, "mix_filter", short)

    _refused(src, "The combined track came out 1 s long")


def test_a_layout_aac_cannot_label_never_replaces_the_file(tmp_path):
    wide = _wave("'" + "|".join(["0.1*sin(2*PI*440*t)"] * 8) + "':c=7.1(wide)")
    stereo = _wave("'0.1*sin(2*PI*440*t)|0.1*sin(2*PI*660*t)':c=stereo")
    src = _voices(
        tmp_path, "jpn", "jpn", codec="flac", sources=(wide, stereo), extra=["-c:a:1", "aac"]
    )

    _refused(src, "cannot keep the 7.1(wide) layout")


def test_combining_does_not_hold_the_file_in_memory(tmp_path, monkeypatch):
    path = tmp_path / "long.mkv"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=s=64x64:r=1:d=600"]
        + ["-f", "lavfi", "-i", "sine=f=440:r=48000:d=600"]
        + ["-f", "lavfi", "-i", "sine=f=880:r=48000:d=2"]
        + ["-map", "0", "-map", "1", "-map", "2", "-c:v", "libx264", "-c:a", "aac", "-ac", "2"]
        + [str(path)],
        check=True,
    )
    commands = _record_commands(monkeypatch)
    real, peaks = subprocess.Popen, []

    class Measured(real):
        def __init__(self, cmd, *args, **kwargs):
            if commands and cmd is commands[0]:
                cmd[1:1] = ["-benchmark"]
                kwargs["stderr"] = bench
            super().__init__(cmd, *args, **kwargs)

    with open(tmp_path / "bench.log", "w+") as bench:
        monkeypatch.setattr(c.subprocess, "Popen", Measured)
        ok, err, final, _ = _compress(str(path), AudioOptions(combine=True))
        monkeypatch.setattr(c.subprocess, "Popen", real)
        bench.seek(0)
        peaks = re.findall(r"maxrss=(\d+)", bench.read())

    assert ok, err
    # Holding the whole mix takes several times this, and grows with the length.
    assert int(peaks[-1]) < 300_000
    assert media_length.packet_length(final, audio=(0,)) == pytest.approx(600, abs=0.1)


def test_with_combine_off_the_command_is_what_it_always_was(monkeypatch, tmp_path):
    def stream(index, kind, **extra):
        return {"index": index, "codec_type": kind, "cover": False, "tags": {}, **extra}

    streams = [
        stream(0, "video", codec_name="h264", ten_bit=False),
        stream(1, "audio", codec_name="ac3", channels=6, bit_rate=640_000),
        stream(2, "audio", codec_name="aac", channels=2, bit_rate=128_000),
    ]
    src, tmp = str(tmp_path / "in.mkv"), str(tmp_path / "tmp.mkv")
    _stub_failing_run(monkeypatch, "boom")
    monkeypatch.setattr(c, "_probe_streams", lambda p: streams)
    monkeypatch.setattr(c, "temp_sibling_path", lambda *a: tmp)
    commands = _record_commands(monkeypatch)

    c._compress_one(src, "hevc", 28, "medium", 1, encoder="libx265", audio=AudioOptions())

    stale = ["BPS", "DURATION", "NUMBER_OF_FRAMES", "NUMBER_OF_BYTES", "_STATISTICS_TAGS"]
    stale += ["_STATISTICS_WRITING_APP", "_STATISTICS_WRITING_DATE_UTC"]
    assert commands[0] == [
        "ffmpeg", "-y", "-i", src, "-map", "0:0", "-map", "0:1", "-map", "0:2",
        "-map_metadata", "0", "-map_chapters", "0", "-c", "copy",
        "-c:v:0", "libx265", "-crf", "28", "-preset", "medium",
        "-c:a", "copy", "-c:a:0", "aac", "-b:a:0", "384k",
        *[a for tag in stale for a in ("-metadata:s:a:0", f"{tag}=")],
        *[a for tag in stale for a in ("-metadata:s:v:0", f"{tag}=")],
        "-progress", "pipe:1", "-nostats", tmp,
    ]  # fmt: skip


def test_combine_preview_matches_what_the_job_does(client, engine, tmp_path):
    wanted = {
        "same.mkv": ("kor", "kor"),
        "codes.mkv": ("deu", "ger"),
        "bare.mkv": ("", "und"),
        "two.mkv": ("jpn", "eng"),
        "half.mkv": ("", "eng"),
        "one.mkv": ("jpn",),
    }
    Session = sessionmaker(bind=engine)
    paths = {}
    with Session() as db:
        lib = Library(name="combine", path=str(tmp_path))
        db.add(lib)
        db.flush()
        for name, languages in wanted.items():
            path = _voices(tmp_path, *languages, name=name)
            row = File(
                library_id=lib.id,
                filename=name,
                path=path,
                size=1,
                audio_tracks=scanner.probe_metadata(path)["audio_tracks"],
            )
            db.add(row)
            db.flush()
            paths[row.id] = path
        unscanned = File(library_id=lib.id, filename="new.mkv", path=str(tmp_path / "n"), size=1)
        db.add(unscanned)
        db.commit()
        ids = [*paths, unscanned.id]

    body = client.post("/api/compress/combine-preview", json={"file_ids": ids}).json()

    named = {key: [os.path.basename(paths[i]) for i in body[key]] for key in body}
    assert named == {
        "combine_ids": ["same.mkv", "codes.mkv", "bare.mkv"],
        "skipped_ids": ["two.mkv", "half.mkv"],
    }
    for file_id, path in paths.items():
        ok, err, final, _ = _compress(path, AudioOptions(combine=True))
        assert ok, err
        combined = len(probe_tracks(final)) == 1 and len(wanted[os.path.basename(path)]) > 1
        assert combined == (file_id in body["combine_ids"]), path
    with Session() as db:
        db.query(File).filter(File.id.in_(ids)).delete()
        db.query(Library).filter(Library.name == "combine").delete()
        db.commit()


@pytest.mark.parametrize("combine, repair", [(True, False), (False, True)])
def test_start_stores_the_audio_picks_and_retry_on_cpu_keeps_them(
    client, engine, tmp_path, monkeypatch, combine, repair
):
    Session = sessionmaker(bind=engine)
    queued = []

    async def fake_enqueue(job_id, fn, *args):
        queued.append(args)

    monkeypatch.setattr("app.api.compress.SessionLocal", Session)
    monkeypatch.setattr("app.api.compress.enqueue", fake_enqueue)
    with Session() as db:
        lib = Library(name="stored", path=str(tmp_path))
        db.add(lib)
        db.flush()
        row = File(library_id=lib.id, filename="a.mkv", path=str(tmp_path / "a.mkv"), size=1)
        db.add(row)
        db.commit()
        file_id = row.id

    body = {"file_ids": [file_id], "combine_audio": combine, "repair_audio": repair}
    job_id = client.post("/api/compress/start", json=body).json()["job_id"]

    with Session() as db:
        job = db.get(Job, job_id)
        assert json.loads(job.settings)["combine_audio"] is combine
        _, args = retry_cpu.restart_job(job, job_id + 1, [str(tmp_path / "a.mkv")])
        db.query(Job).filter(Job.id == job_id).delete()
        db.query(File).filter(File.id == file_id).delete()
        db.query(Library).filter(Library.name == "stored").delete()
        db.commit()
    for audio in (queued[0][-1], args[-1]):
        assert audio.combine is combine
        assert audio.repair is repair


def _spaced_voices(folder, name, codec="aac", extra=()):
    """Two tracks in one language, sounding 1 s and 3.5 s after the picture starts."""
    late = [
        ("-itsoffset", str(start), "-f", "lavfi", "-i", f"sine=f={freq}:r=48000:d=3")
        for start, freq in ((1, 440), (3.5, 880))
    ]
    return _voices(
        folder, "", "", name=name, codec=codec, seconds=8, sources=late, extra=list(extra)
    )


def _onsets(path):
    """Seconds from the picture's start to the first sound of each of the 440 and 880 Hz tones."""
    streams = json.loads(
        subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,start_time"]
            + ["-of", "json", path],
            capture_output=True,
            text=True,
            check=True,
        ).stdout
    )["streams"]
    picture = next(float(s["start_time"]) for s in streams if s["codec_type"] == "video")
    found = {}
    for track, s in enumerate(s for s in streams if s["codec_type"] == "audio"):
        heard = _decoded(path, 1, track)[:, 0]
        for freq in (440, 880):
            turn = np.exp(-2j * np.pi * freq * np.arange(len(heard)) / 48000)
            level = 2 * np.abs(np.convolve(heard * turn, np.ones(480) / 480, "same"))
            if len(at := np.flatnonzero(level > 0.05)):
                found[freq] = float(s["start_time"]) + at[0] / 48000 - picture
    return found


@pytest.mark.parametrize(
    ("name", "codec", "extra"),
    [
        ("a.mkv", "aac", ()),
        ("a.mp4", "aac", ()),
        ("a.mov", "aac", ()),
        ("a.flv", "aac", ()),
        ("a.webm", "libopus", ("-c:v", "libvpx")),
    ],
)
def test_a_combined_layer_keeps_its_place_against_the_picture(tmp_path, name, codec, extra):
    src = _spaced_voices(tmp_path, name, codec, extra)
    assert _onsets(src) == pytest.approx({440: 1.0, 880: 3.5}, abs=0.03)

    ok, err, final, _ = _compress(src, AudioOptions(combine=True))

    assert ok, err
    assert len(probe_tracks(final)) == 1
    assert _onsets(final) == pytest.approx({440: 1.0, 880: 3.5}, abs=0.03)


@pytest.mark.parametrize(
    ("name", "codec", "extra"),
    [
        ("a.ts", "aac", ()),
        ("a.m2ts", "ac3", ()),
        # The contents decide, not the name.
        ("a.mp4", "aac", ("-f", "mpegts")),
        ("a.mpg", "mp2", ("-c:v", "mpeg2video")),
        ("a.ogv", "libvorbis", ("-c:v", "libtheora")),
    ],
)
def test_combine_refuses_a_file_whose_tracks_would_slide(tmp_path, name, codec, extra):
    src = _spaced_voices(tmp_path, name, codec, extra)

    _refused(src, "would lose its sync with the picture")


def test_a_transport_stream_that_keeps_its_tracks_is_still_compressed(tmp_path):
    src = _voices(tmp_path, "jpn", "eng", name="a.ts")

    ok, err, final, _ = _compress(src, AudioOptions(combine=True))

    assert ok, err
    assert len(probe_tracks(final)) == 2


def test_combine_preview_leaves_out_a_file_the_job_would_refuse(client, engine, tmp_path):
    Session = sessionmaker(bind=engine)
    tracks = json.dumps([{"language": "jpn"}, {"language": "jpn"}])
    with Session() as db:
        lib = Library(name="shifting", path=str(tmp_path))
        db.add(lib)
        db.flush()
        rows = [
            File(library_id=lib.id, filename=n, path=str(tmp_path / n), size=1, audio_tracks=tracks)
            for n in ("a.ts", "b.mkv")
        ]
        rows[0].container, rows[1].container = "mpegts", "matroska,webm"
        db.add_all(rows)
        db.commit()
        ts, mkv = (row.id for row in rows)

    body = client.post("/api/compress/combine-preview", json={"file_ids": [ts, mkv]}).json()

    with Session() as db:
        db.query(File).filter(File.id.in_([ts, mkv])).delete()
        db.query(Library).filter(Library.name == "shifting").delete()
        db.commit()
    assert body == {"combine_ids": [mkv], "skipped_ids": []}


@pytest.mark.parametrize(
    ("stderr", "shown", "device_retry"),
    [
        ("decode_slice_header error", "could not be decoded cleanly", False),
        ("Cannot load libcuda.so.1", "Cannot load libcuda.so.1", True),
    ],
)
def test_too_many_decode_errors_on_a_gpu_keep_both_retries(
    tmp_path, monkeypatch, stderr, shown, device_retry
):
    src = _voices(tmp_path, "jpn", "jpn")
    # 69 is ffmpeg's exit status past `-max_error_rate`.
    fake = ["sh", "-c", f"echo '{stderr}' >&2; exit 69"]
    monkeypatch.setattr(c, "_build_compress_cmd", lambda *a, **k: fake)

    ok, err, _, gpu_failed = c._compress_one(
        src, "hevc", 28, "medium", 1, encoder="hevc_nvenc", audio=AudioOptions(combine=True)
    )

    assert not ok and gpu_failed
    assert err.startswith("GPU encode failed") and shown in err
    assert is_hwaccel_failure(err) is device_retry


def _covered_mp4(folder):
    """An MP4 with two Japanese tracks, a subtitle and a cover picture."""
    plain = _voices(folder, "jpn", "jpn", name="plain.mkv")
    (folder / "s.srt").write_text("1\n00:00:00,000 --> 00:00:01,000\nhi\n")
    cover, path = str(folder / "cover.jpg"), str(folder / "covered.mp4")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=red:s=64x48"]
        + ["-frames:v", "1", cover],
        check=True,
    )
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", plain, "-i", str(folder / "s.srt"), "-i", cover]
        + ["-map", "0", "-map", "1", "-map", "2", "-c", "copy", "-c:s", "mov_text"]
        + ["-disposition:v:1", "attached_pic", path],
        check=True,
    )
    return path


@pytest.mark.parametrize("caller", ["compress", "audio controls"])
def test_the_combined_track_goes_before_the_subtitles_of_an_mp4_with_a_cover(tmp_path, caller):
    src = _covered_mp4(tmp_path)

    def kinds():
        return [s["codec_type"] for s in _ffprobe(src)["streams"]]

    assert kinds() == ["video", "audio", "audio", "subtitle", "video"]

    if caller == "compress":
        ok, err, _, _ = _compress(src, AudioOptions(combine=True))
        assert ok, err
    else:
        change = TrackChange(expect=(("jpn", None), ("jpn", None)), combine=(0, 1))
        apply_change(src, change, job_id=None, progress=lambda f: None, note=lambda *a: None)

    assert kinds() == ["video", "audio", "subtitle", "video"]
