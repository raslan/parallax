from sqlalchemy.orm import sessionmaker

from app.models.file import File
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services.compressor import _build_compress_cmd, _resolve_encoder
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


def test_build_cmd_vaapi_pins_device(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "h264_vaapi", "hevc": "hevc_vaapi"})

    cmd = _build_compress_cmd("/in.mp4", "/out.mp4", "hevc", 28, "medium", gpu=_amd())

    assert cmd[cmd.index("-hwaccel") + 1] == "vaapi"
    assert cmd[cmd.index("-hwaccel_device") + 1] == "/dev/dri/renderD128"


def test_build_cmd_vaapi_no_gpu_omits_hwaccel_entirely(monkeypatch):
    import app.services.compressor as c

    monkeypatch.setattr(c, "_get_encoders", lambda: {"h264": "h264_vaapi", "hevc": "hevc_vaapi"})

    cmd = _build_compress_cmd("/in.mp4", "/out.mp4", "hevc", 28, "medium", gpu=None)

    assert "-hwaccel" not in cmd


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
    ):
        calls.append(gpu.index if gpu else None)
        if len(calls) == 1:
            return False, "Error initializing CUDA device: no CUDA-capable device", None
        return True, None, path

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
    ):
        barrier.wait()  # only returns once all 4 workers are running at once
        return True, None, path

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
    ):
        calls.append(gpu)
        return True, None, path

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
            (1, "audio", "ac3"),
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
    plan = c_plan(".mkv", _streams((0, "video", "h264"), (1, "data", "bin_data")))

    assert plan.map_args == ["-map", "0:0"]
    assert plan.notes == ["data stream 1 left out: .mkv cannot hold it"]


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
    streams[2]["chapter_track"] = True

    plan = c_plan(".mp4", streams)

    assert plan.map_args == ["-map", "0:0", "-map", "0:1"]
    assert plan.notes == []
    # Matroska cannot hold the telemetry track, and says so; the chapter track is never copied
    assert c_plan(".mkv", streams).notes == ["data stream 1 left out: .mkv cannot hold it"]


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


def c_plan(ext, streams):
    from app.services.compressor import _plan_streams

    return _plan_streams(ext, streams)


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
            "-disposition:a:1", "default", "-attach", str(font), "-attach", str(cover),
            "-metadata:s:t:0", "mimetype=font/ttf", "-metadata:s:t:1", "mimetype=image/jpeg",
            str(out),
        ],
        check=True,
    )  # fmt: skip
    return str(out)


def _run_cmd(c, src, dst, **kw):
    import subprocess

    streams = c._probe_streams(src)
    plan = c._plan_streams(c.os.path.splitext(dst)[1], streams)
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

    _run_cmd(c, src, dst, vf="scale=-2:120")

    probed = _ffprobe(dst)
    kinds = [(s["codec_type"], s.get("codec_name")) for s in probed["streams"]]
    assert kinds == [
        ("video", "hevc"),
        ("audio", "ac3"),  # audio untouched by a video-only change
        ("audio", "aac"),
        ("subtitle", "subrip"),
        ("video", "mjpeg"),  # the cover picture: copied, not turned into HEVC video
        ("attachment", None),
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

    _run_cmd(c, src, dst)

    kinds = [(s["codec_type"], s.get("codec_name")) for s in _ffprobe(dst)["streams"]]
    assert kinds[0] == ("video", "hevc")
    assert [k for k in kinds if k[0] == "audio"] == [("audio", "ac3"), ("audio", "aac")]
    assert ("subtitle", "mov_text") in kinds
    assert all(k[0] != "attachment" for k in kinds)
