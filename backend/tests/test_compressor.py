import pytest
from sqlalchemy.orm import sessionmaker

import app.services.compressor as c
from app.models.file import File
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services.compressor import AudioOptions, _build_compress_cmd, _resolve_encoder
from app.services.gpu_pool import GPUDevice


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
    # -hwaccel_device must precede -i to affect decode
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

    # QSV takes the render node through a VAAPI device it derives from: the path after `qsv=qs:`
    # would be ignored (ffmpeg picks the first Intel device whatever it says).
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
    assert calls[0] != calls[1]  # retried on the other device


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
    # A file that starts after the cancel lands used to return a 3-part result, which blew up
    # `do_one` with the GPU slot still held; the next file then waited for that slot forever
    # and the job stayed RUNNING.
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
    # max_concurrent_transcodes now means "per GPU" — with capacity 2 and 2
    # GPUs, up to 4 files must run truly simultaneously (not capped at 2,
    # the old "total across all GPUs" meaning).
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
        barrier.wait()  # only returns once all 4 workers are running at once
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
    monkeypatch.setattr(gp, "detect_gpus", lambda: [])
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


# --- what the output keeps --------------------------------------------------


def _streams(*specs):
    """(index, codec_type, codec_name[, "cover"]) tuples as `_probe_streams` returns them."""
    return [
        {"index": s[0], "codec_type": s[1], "codec_name": s[2], "cover": s[3:] == ("cover",)}
        for s in specs
    ]


def test_build_cmd_maps_everything_and_re_encodes_only_the_picture(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "libx264", "hevc": "libx265"})

    cmd = _build_compress_cmd("/in.mkv", "/out.mkv", "hevc", 28, "medium")

    assert cmd[cmd.index("-map") + 1] == "0"  # no explicit plan: every stream
    assert cmd[cmd.index("-map_metadata") + 1] == "0"
    assert cmd[cmd.index("-map_chapters") + 1] == "0"
    assert cmd[cmd.index("-c") + 1] == "copy"
    # the encoder is set for the picture's output stream only, so a cover is copied, not encoded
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
    assert plan.video_ordinals == [0]  # the cover is output video stream 1: copied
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
    # the cover is output video stream 1 and is flagged so MP4 will hold it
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
    # Matroska cannot hold the telemetry track, and says so; the chapter track is never copied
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


# --- end to end with the real ffmpeg ----------------------------------------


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
    cover = tmp_path / "cover.jpg"  # Matroska lists a cover.* attachment as an mjpeg video stream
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
        ("audio", "ac3"),  # audio untouched by a video-only change
        ("audio", "aac"),
        ("subtitle", "subrip"),
        ("video", "mjpeg"),  # the cover picture: copied, not turned into HEVC video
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


# --- audio options ----------------------------------------------------------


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

    # only the second track (output audio stream 1) is converted; surround gets double the rate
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

    # ac3 192k -> AAC at the source rate (target 256k would be an up-conversion);
    # AAC 96k is under the target, so it is left alone; AAC 160k likewise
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
    ]  # capped at the source rate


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
    """An AAC stereo track (English, default) next to an AC3 5.1 one (Japanese), plus a subtitle."""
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
    assert (first["codec_name"], first["channels"]) == ("aac", 2)  # copied
    assert (second["codec_name"], second["channels"]) == ("aac", 6)  # AC3 5.1 -> AAC 5.1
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


# --- the audio options API --------------------------------------------------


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
    """`args` without the `-metadata:s:X:N TAG=` pairs that clear a re-encoded stream's stats."""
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
    assert set(cleared) == {"-metadata:s:a:0"}  # only the converted track, not the copied AAC one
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
    # what mkvmerge leaves on every track: a size statistic that goes stale once re-encoded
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
    assert tags[0].get("BPS") == "128000"  # copied: still true
    assert "BPS" not in tags[1]  # converted from 640k AC3: the old figure is gone


class _Completed:
    stdout = ""

    def __init__(self, *a, **k):
        pass


class _FailingPopen:
    """An ffmpeg run that exits 1 with whatever stderr `_read_and_remove` is stubbed to give.

    `stdout` is an attribute, not a method, as on a real Popen: the runner reads
    `proc.stdout.readline`.
    """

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
    """The duration probe answers empty; the encode run fails with `stderr`."""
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
    """The encoder run never starts (driver/device error) — still a GPU encode failure."""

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
    assert job.processed_files == 2
    assert "1 of 3" in (job.error or "")
    db.close()


def test_native_quality_never_reaches_zero_which_means_unset():
    from app.services.compressor import _encoder_args

    # QSV treats global_quality 0 as "rate control off" and VAAPI treats qp 0 as "unset"
    assert _encoder_args("hevc_qsv", "hevc", 0, "medium", None)[3] == "1"
    assert _encoder_args("hevc_vaapi", "hevc", 0, "medium", None)[5] == "1"


# ---- 10-bit sources on QSV and VAAPI keep their bit depth ----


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
    # hardware H.264 encoders have no 10-bit profile
    cmd = _build_compress_cmd(
        "/in.mkv", "/out.mkv", "h264", 23, "medium", gpu=_intel_qsv(), ten_bit=True
    )
    assert "p010" not in cmd[cmd.index("-filter:v:0") + 1]
    cmd = _build_compress_cmd("/in.mkv", "/out.mkv", "hevc", 35, "medium", gpu=_intel_qsv())
    assert "nv12" in cmd[cmd.index("-filter:v:0") + 1]


# --- odd-sized sources -------------------------------------------------------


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
        ("722x405", "yuv422p", "722,405,yuv422p"),  # 4:2:2 holds an odd height
        ("721x405", "yuv444p", "721,405,yuv444p"),  # 4:4:4 holds both: nothing to drop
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
    assert "-hwaccel_output_format" not in cmd  # the crop reads frames in system memory


@pytest.mark.parametrize("encoder", ["h264_nvenc", "hevc_nvenc"])
def test_build_cmd_decodes_an_odd_source_on_the_cpu_for_nvenc(encoder):
    # NVDEC hands out odd sizes rounded up to even, with a row or column that is not picture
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
    # NVENC has no 10-bit H.264 and fails on such frames.
    cmd = _build_compress_cmd(
        "/in.mkv", "/out.mkv", "h264", 23, "medium", encoder="h264_nvenc", vf=vf, ten_bit=True
    )

    assert cmd[cmd.index("-filter:v:0") + 1] == expected
    assert "-hwaccel_output_format" not in cmd


def test_build_cmd_keeps_a_ten_bit_source_deep_for_hevc_nvenc():
    args = ("/in.mkv", "/out.mkv", "hevc", 23, "medium")

    deep = _build_compress_cmd(*args, encoder="hevc_nvenc", ten_bit=True)

    assert deep == _build_compress_cmd(*args, encoder="hevc_nvenc")
