import concurrent.futures as _cf
import json
import os
import queue as _queue
import re
import shutil
import subprocess
import tempfile
import threading
from collections.abc import Callable
from functools import partial

from app.database import SessionLocal
from app.models.file import File
from app.models.job import Job, JobStatus
from app.services import file_props, media_length
from app.services.common import (
    arm_cancel,
    clear_cancel,
    fail_job,
    kill_on_cancel,
    log,
    now,
    output_name_taken,
    replace_source,
    should_cancel,
    temp_sibling_path,
)
from app.services.compressor import (
    _MP4_FAMILY,
    _NEEDS_REMUX,
    AudioOptions,
    StreamPlan,
    _cleanup,
    _encoder_args,
    _is_ten_bit,
    _plan_streams,
    _probe_streams,
    _read_and_remove,
    _rescan_after_job,
    even_crop_filter,
    extract_covers,
    odd_size_note,
    per_stream_encoder_args,
)
from app.services.encoder import (
    codec_for_source,
    encoder_for_codec,
    family_for_encoder,
    hw_init_args,
    hw_upload_filter,
)
from app.services.gpu_pool import GPUDevice, GpuPool, is_hwaccel_failure
from app.services.originals_common import back_up
from app.services.retry_cpu import gpu_failure_message, mark_gpu_failed, software_encoder

_HEVC_ENCODERS = {"libx265", "hevc_nvenc", "hevc_qsv", "hevc_amf", "hevc_vaapi"}

_TRIM_KEYFRAME_TOLERANCE = 0.5  # seconds — how close a preceding keyframe must be
# to trust a stream-copy trim at trim_start. Beyond this, ffmpeg's copy-mode seek
# silently snaps back to that earlier keyframe while the requested duration is
# still computed from the (unreached) target — producing a barely-trimmed or
# untrimmed output that still reports success. Forcing a re-encode in that case
# is correct: a single `-ss` before `-i` is frame-accurate once ffmpeg is actually
# decoding (verified empirically — this is not true in `-c copy` mode, which is
# exactly why this check exists).

# Matroska's demuxer lands on the keyframe *before* the one aimed at (ffmpeg backs the seek off
# to allow for B-frame reordering), so a copy trim there aims a little past the keyframe, as
# `stream_cache` does. MP4 and MOV seek exactly, and aiming past would hide the first frames.
_SEEKS_EARLY = {".mkv", ".webm"}
_SEEK_MARGIN = 0.2
# MPEG-TS has no seek index, so an input seek lands on a later keyframe. A re-encoded trim
# seeks this far short and decodes the rest away.
_NO_SEEK_INDEX = {".ts", ".mts", ".m2ts"}
_SEEK_LEAD = 30.0


def _build_toolbox_cmd(
    input_path: str,
    output_path: str,
    duration: float,
    trim_start: float,
    trim_end: float,
    audio_channel: str
    | None,  # "left" | "right" | None — already resolved, "auto" is resolved upstream
    rotate_deg: int | None,
    normalize: bool,
    faststart: bool,
    sync_offset_ms: float | None,
    source_codec: str
    | None = None,  # e.g. "h264", "hevc", "av1" — used to pick rotate's output codec
    force_video_reencode: bool = False,
    copy_seek_start: float | None = None,  # actual keyframe-snapped seek point, copy-mode only
    rebase_pts: bool = False,  # matroska-family output needs pts rezeroed after a trimmed reencode
    gpu: GPUDevice | None = None,
    encoder: str | None = None,
    copy_seek_to: float | None = None,  # copy-mode `-ss` when it must differ from trim_start
    odd_size: bool = False,
    ten_bit: bool = False,
    plan: StreamPlan | None = None,
) -> list[str]:
    needs_video_reencode = rotate_deg is not None or force_video_reencode
    needs_audio_reencode = audio_channel is not None or normalize or rebase_pts
    has_dual_input = sync_offset_ms is not None

    reencode_encoder: str | None = None
    hwaccel_args: list[str] = []
    crop: str | None = None
    cpu_filter = False
    if needs_video_reencode:
        reencode_encoder = encoder or encoder_for_codec(source_codec)
        crop = even_crop_filter(reencode_encoder) if odd_size else None
        cpu_filter = rotate_deg is not None or crop is not None
        nvenc = reencode_encoder in ("h264_nvenc", "hevc_nvenc")
        vaapi = reencode_encoder in ("h264_vaapi", "hevc_vaapi")
        # An odd source skips NVDEC, which hands out the size rounded up to even.
        if nvenc and not odd_size:
            # Rotate's transpose is a CPU filter: leaving decoded frames in GPU memory
            # (-hwaccel_output_format cuda) makes ffmpeg fail with "Impossible to convert
            # between the formats" and then "Could not open encoder". Decode still runs
            # on the GPU; ffmpeg downloads frames for the filter and NVENC re-uploads.
            hwaccel_args = ["-hwaccel", "cuda"]
            if not cpu_filter:
                hwaccel_args += ["-hwaccel_output_format", "cuda"]
            if gpu:
                hwaccel_args += ["-hwaccel_device", gpu.index]
        elif vaapi and gpu and source_codec == "av1":
            # With -hwaccel ffmpeg picks its own av1 decoder, which has no software fallback and
            # fails on a GPU that cannot decode AV1: decode on the CPU and upload.
            hwaccel_args = hw_init_args("vaapi", gpu.index)
        elif vaapi and gpu:
            # Same CPU-filter constraint as NVENC above: rotate can't consume VAAPI
            # surfaces. transpose_vaapi isn't a way out — it needs driver VPP support
            # that some iGPUs lack (Intel Gen9.5 iHD: "requested VAProfile is not
            # supported") — so decode on the GPU, filter on the CPU, hwupload back.
            hwaccel_args = ["-hwaccel", "vaapi", "-hwaccel_device", gpu.index]
            if not cpu_filter:
                hwaccel_args += ["-hwaccel_output_format", "vaapi"]

    aimed = copy_seek_to is not None and not needs_video_reencode
    seek_to = copy_seek_to if aimed else trim_start
    ss_args = ["-ss", str(seek_to)] if trim_start > 0 else []
    output_ss: list[str] = []
    unindexed = os.path.splitext(input_path)[1].lower() in _NO_SEEK_INDEX
    if trim_start > 0 and needs_video_reencode and unindexed:
        lead = min(trim_start, _SEEK_LEAD)
        ss_args = ["-ss", str(trim_start - lead)] if trim_start > lead else []
        output_ss = ["-ss", str(lead)]

    cmd = ["ffmpeg", "-y", *hwaccel_args, *ss_args, "-i", input_path]

    if has_dual_input:
        cmd += [*ss_args, "-itsoffset", str(sync_offset_ms / 1000), "-i", input_path]
    cmd += output_ss
    audio_input = 1 if has_dual_input else 0  # the plan was built with the same number
    cmd += plan.map_args if plan else ["-map", "0:v:0", "-map", f"{audio_input}:a?"]
    # In Matroska the plan maps subtitles itself, ahead of the attachments: ffmpeg fails with
    # "Received a packet for an attachment stream" when one comes before a subtitle track.
    if not plan or os.path.splitext(output_path)[1].lower() in _MP4_FAMILY:
        cmd += ["-map", "0:s?"]
    cmd += ["-map_chapters", "0"]
    # A cover mapped beside the picture must stay out of the filters, encoder and tag.
    pictures = [f"v:{k}" for k in plan.video_ordinals] if plan and plan.has_cover else ["v"]

    # Only a trim from the end limits the length: with none, ffmpeg copies to the real end.
    if trim_end > 0:
        # In copy mode, ffmpeg's `-ss` seek actually lands on `copy_seek_start`
        # (the nearest preceding keyframe), not on `trim_start` — so the clip
        # length must be measured from there or the requested tail gets clipped.
        # An aimed seek counts `-t` from where it aimed, not from the keyframe it lands on.
        if aimed:
            seek_start = copy_seek_to
        elif copy_seek_start is not None and not needs_video_reencode:
            seek_start = copy_seek_start
        else:
            seek_start = trim_start
        clip_len = duration - seek_start - trim_end
        cmd += ["-t", str(clip_len)]

    vf_filters = []
    if rotate_deg == 90:
        vf_filters.append("transpose=1")
    elif rotate_deg == 270:
        vf_filters.append("transpose=2")
    elif rotate_deg == 180:
        vf_filters.append("transpose=1,transpose=1")
    if crop:  # after the transpose, so it reads the rotated sides
        vf_filters.append(crop)
    if rebase_pts:
        # Matroska/webm muxing preserves the source's absolute timestamps after a
        # reencoded `-ss` trim (unlike mp4, which rezeros automatically) — the
        # container's declared duration ends up wrong (full original length, not
        # the trimmed length) unless pts is explicitly rebased to start at 0.
        vf_filters.append("setpts=PTS-STARTPTS")
    if reencode_encoder in ("h264_vaapi", "hevc_vaapi") and gpu:
        # Always uploaded: the decoder falls back to the CPU for what the GPU cannot decode (ffv1,
        # mpeg4, 4:4:4), even when asked for GPU frames. Hardware H.264 has no 10-bit profile.
        surfaces = "-hwaccel_output_format" in hwaccel_args
        deep = ten_bit and reencode_encoder == "hevc_vaapi"
        vf_filters.append(hw_upload_filter("vaapi", deep, surfaces))
    if vf_filters:
        for spec in pictures:
            cmd += ["-vf" if spec == "v" else f"-filter:{spec}", ",".join(vf_filters)]

    out_ext = os.path.splitext(output_path)[1].lower()

    cmd += ["-c", "copy"]  # for attachment streams; every later option overrides it
    if needs_video_reencode:
        # Near-lossless (18), the encoder's own constant-quality arguments: NVENC, QSV and VAAPI
        # have no -crf, and ffmpeg ignores it silently, leaving a low default bitrate.
        codec = codec_for_source(source_codec)
        enc_args = _encoder_args(reencode_encoder, codec, 18, "medium", gpu)
        cmd += per_stream_encoder_args(enc_args, pictures)
        if reencode_encoder in _HEVC_ENCODERS and out_ext in _MP4_FAMILY:
            cmd += [a for spec in pictures for a in (f"-tag:{spec}", "hvc1")]
    else:
        cmd += ["-c:v", "copy"]

    af_filters = []
    if audio_channel == "left":
        af_filters.append("pan=stereo|c0=c0|c1=c0")
    elif audio_channel == "right":
        af_filters.append("pan=stereo|c0=c1|c1=c1")
    if rebase_pts:
        af_filters.append("asetpts=PTS-STARTPTS")
    if normalize:
        af_filters.append("loudnorm=I=-16:TP=-1.5:LRA=11")
    if af_filters:
        cmd += ["-af", ",".join(af_filters)]

    cmd += ["-c:a", "aac", "-b:a", "192k"] if needs_audio_reencode else ["-c:a", "copy"]
    cmd += ["-c:s", "copy"]
    if plan:
        cmd += plan.stream_args  # after the defaults above: the last matching option wins

    if faststart and out_ext in _MP4_FAMILY:
        cmd += ["-movflags", "+faststart"]

    cmd += ["-progress", "pipe:1", "-nostats", output_path]
    return cmd


_CHANNEL_BLOCK_RE = re.compile(r"Channel:\s*(\d+)\s*.*?RMS level dB:\s*(-?[\d.]+|-inf)", re.S)


def parse_channel_rms(astats_output: str) -> dict[int, float]:
    result: dict[int, float] = {}
    for chan_str, rms_str in _CHANNEL_BLOCK_RE.findall(astats_output):
        result[int(chan_str)] = float("-inf") if rms_str == "-inf" else float(rms_str)
    return result


def _parse_last_keyframe_at_or_before(csv_output: str, target: float) -> float | None:
    """Parse ffprobe `packet=pts_time,flags` CSV output (one `pts,flags` pair per
    line, flags containing 'K' for a keyframe packet). Returns the pts_time of the
    last keyframe at or before `target` seconds, or None if none is found."""
    last_kf: float | None = None
    for line in csv_output.strip().splitlines():
        parts = line.split(",")
        if len(parts) != 2:
            continue
        pts_str, flags = parts
        if "K" not in flags:
            continue
        try:
            pts = float(pts_str)
        except ValueError:
            continue
        if pts <= target and (last_kf is None or pts > last_kf):
            last_kf = pts
    return last_kf


def _timeline_offset(path: str) -> float:
    """How far after zero a Matroska file's timestamps start: `-ss` counts from there, packet
    times do not. 0 for other containers, an unreadable file, or a slightly negative start (audio
    priming)."""
    if os.path.splitext(path)[1].lower() not in _SEEKS_EARLY:
        return 0.0
    try:
        proc = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=start_time",
                "-of",
                "csv=p=0",
                path,
            ],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        return max(0.0, float(proc.stdout.strip()))
    except Exception:
        return 0.0


def _video_packets(path: str, start: float, end: float) -> str:
    """ffprobe's `pts_time,flags` lines for the video packets between two timestamps."""
    proc = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "packet=pts_time,flags",
            "-read_intervals",
            f"{start}%{end}",
            "-of",
            "csv=p=0",
            path,
        ],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    return proc.stdout


def _nearest_keyframe_at_or_before(path: str, target: float) -> float | None:
    """Probe the video stream for the last keyframe at or before `target` seconds, on the
    timeline `-ss` uses: where a stream-copy trim there can start."""
    offset = _timeline_offset(path)
    at = target + offset
    # Bound the interval's start so ffprobe seeks near `target` instead of
    # demuxing every packet from the start of the file — an unbounded `%target`
    # is cheap for early trims but reads the whole prefix (and can time out) on
    # a deep trim into a long file. Any keyframe outside this window is already
    # further than _TRIM_KEYFRAME_TOLERANCE away, so it would force a re-encode
    # regardless — narrowing the window doesn't change the result.
    # The end is a second past the target: ffprobe stops short of a packet right on it.
    try:
        lines = _video_packets(path, max(0.0, at - 30), at + 1)
    except Exception:
        return None
    found = _parse_last_keyframe_at_or_before(lines, at + 0.001)
    return None if found is None else found - offset


def _seek_past_keyframe(path: str, keyframe: float) -> float:
    """The `-ss` that makes a Matroska stream copy start on `keyframe`: `_SEEK_MARGIN` past it,
    but short of the next keyframe, so the cut can never take more than was asked."""
    offset = _timeline_offset(path)
    at = keyframe + offset
    try:
        lines = _video_packets(path, max(0.0, at), at + _SEEK_MARGIN + 1)
    except Exception:
        return keyframe  # at worst it lands early, which the length check refuses
    aim = keyframe + _SEEK_MARGIN
    for line in lines.splitlines():
        pts, _, flags = line.partition(",")
        if "K" not in flags:
            continue
        try:
            later = float(pts) - offset
        except ValueError:
            continue
        if later > keyframe + 0.001:
            aim = min(aim, later - 0.001)
    return round(aim, 6)


def detect_louder_channel(path: str) -> str:
    proc = subprocess.run(
        ["ffmpeg", "-i", path, "-t", "120", "-filter:a", "astats", "-f", "null", "-"],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    rms = parse_channel_rms(proc.stderr)
    left_db = rms.get(1, float("-inf"))
    right_db = rms.get(2, float("-inf"))
    return "left" if left_db >= right_db else "right"


def _resolve_audio_channel(path: str, audio_channel: str | None) -> str | None:
    if audio_channel == "auto":
        return detect_louder_channel(path)
    return audio_channel


def _toolbox_fix_one(
    file_path: str,
    settings: dict,
    job_id: int,
    progress_cb: Callable[[float], None] | None = None,
    note_cb: Callable[..., None] | None = None,
    keep_original: bool = True,
    gpu_pools: dict[str, GpuPool] | None = None,
    force_cpu: bool = False,
) -> tuple[bool, str | None, str | None, bool]:
    """Apply the configured fix(es) to one file in-place.

    Returns (success, error_msg, final_path, gpu_failed). final_path is the file's path after
    the fix — usually unchanged, but differs from the input path when a forced video reencode
    required remuxing out of a container that can't hold the chosen encoder (e.g. .webm ->
    .mkv). None when the fix failed.

    `gpu_failed` is True only when a hardware encoder was in use, the run failed, and it was
    not a cancel; a fix set that never re-encodes video can never set it.
    """
    if should_cancel(job_id):
        return False, "Cancelled", None, False
    src = file_path
    base, ext = os.path.splitext(src)

    duration = 0.0
    try:
        probe = subprocess.run(
            [
                "ffprobe",
                "-v",
                "quiet",
                "-show_entries",
                "format=duration",
                "-print_format",
                "csv=p=0",
                src,
            ],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        if probe.stdout.strip():
            duration = float(probe.stdout.strip().split("\n")[0])
    except Exception:
        pass

    trim_start = settings.get("trim_start") or 0
    trim_end = settings.get("trim_end") or 0
    trimming = trim_start > 0 or trim_end > 0

    if trimming:
        # The header's length (above, for progress) can be wrong; a cut is sized from the packets.
        measured = media_length.packet_length(src, video=True, job_id=job_id)
        if should_cancel(job_id):
            return False, "Cancelled", None, False
        if measured is None or measured - trim_start - trim_end < 1.0:
            return False, "Could not determine file duration or trim exceeds duration", None, False
        duration = measured

    force_video_reencode = False
    nearest_kf: float | None = None
    if trim_start > 0:
        if should_cancel(job_id):
            return False, "Cancelled", None, False
        nearest_kf = _nearest_keyframe_at_or_before(src, trim_start)
        if nearest_kf is None or (trim_start - nearest_kf) > _TRIM_KEYFRAME_TOLERANCE:
            force_video_reencode = True
            if note_cb:
                note_cb(
                    f"Trim: no keyframe within {_TRIM_KEYFRAME_TOLERANCE}s of "
                    f"{trim_start}s — re-encoding video"
                )

    needs_video_reencode = settings.get("rotate_deg") is not None or force_video_reencode
    copy_seek_to = None
    if nearest_kf is not None and not needs_video_reencode and ext.lower() in _SEEKS_EARLY:
        copy_seek_to = _seek_past_keyframe(src, nearest_kf)

    if needs_video_reencode and ext.lower() in _NEEDS_REMUX:
        # The chosen hardware/software encoder is almost always H.264/HEVC —
        # webm/flv/avi/wmv can't hold those, so remux into mkv (same as Compress
        # does for the identical container set) instead of forcing a slow,
        # GPU-less codec just to keep the original extension.
        out_ext = ".mkv"
    else:
        out_ext = ext.lower() or ".mkv"
    tmp = temp_sibling_path(src, out_ext, "compressing")  # fs watcher skips `.compressing*`
    dst = src if out_ext == ext.lower() else (base + out_ext)
    if taken := output_name_taken(src, dst):
        return False, taken, None, False

    # Matroska (the only remux target, and a source that's already native .mkv)
    # doesn't auto-rezero timestamps after a reencoded `-ss` trim the way mp4
    # does — see _build_toolbox_cmd's rebase_pts handling.
    rebase_pts = trim_start > 0 and needs_video_reencode and out_ext == ".mkv"

    audio_setting = settings.get("audio_channel")
    try:
        audio_channel = _resolve_audio_channel(src, audio_setting)
    except Exception:
        if audio_setting == "auto":
            return False, "Could not detect louder audio channel", None, False
        audio_channel = None

    if audio_channel == "right":
        channel_count = 2
        try:
            ch_probe = subprocess.run(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-select_streams",
                    "a:0",
                    "-show_entries",
                    "stream=channels",
                    "-of",
                    "csv=p=0",
                    src,
                ],
                capture_output=True,
                text=True,
                timeout=30,
                check=False,
            )
            if ch_probe.stdout.strip():
                channel_count = int(ch_probe.stdout.strip().split("\n")[0])
        except Exception:
            pass
        if channel_count < 2:
            return False, "Source has no right channel — file is mono", None, False

    source_codec = None
    odd_size: str | None = None
    ten_bit = False
    if settings.get("rotate_deg") is not None or force_video_reencode:
        try:
            codec_probe = subprocess.run(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-select_streams",
                    "v:0",
                    "-show_entries",
                    "stream=codec_name,width,height,pix_fmt",
                    "-of",
                    "csv=p=0",
                    src,
                ],
                capture_output=True,
                text=True,
                timeout=30,
                check=False,
            )
            if codec_probe.stdout.strip():
                fields = codec_probe.stdout.strip().split("\n")[0].split(",")
                source_codec = fields[0]
                width, height = int(fields[1]), int(fields[2])
                ten_bit = _is_ten_bit(fields[3])
                if width % 2 or height % 2:
                    odd_size = f"{width}x{height}"
        except Exception:
            pass

    # Compress's stream plan, every audio track "kept" (the audio fixes set their own codec).
    # MP4 subtitles are copied as they are by `_build_toolbox_cmd`, not planned.
    skipped = {"subtitle"} if out_ext in _MP4_FAMILY else set()
    streams = _probe_streams(src)
    cover_dir = tempfile.mkdtemp(prefix="covers_")  # removed after the encode
    unread = extract_covers(src, streams, cover_dir) if out_ext == ".mkv" else []
    plan = None
    if streams is not None:
        plan = _plan_streams(
            out_ext,
            [s for s in streams if s["codec_type"] not in skipped],
            AudioOptions(mode="copy"),
            audio_input=1 if settings.get("sync_offset_ms") is not None else 0,
        )
    if note_cb:
        lost = ["cover art, attachments and data tracks left out: the streams could not be read"]
        for note in unread + (plan.notes if plan else lost):
            note_cb(note, "warning")

    gpu = None
    pool = None
    reencode_encoder = None
    hw = False
    if needs_video_reencode:
        # No GPU writes 10-bit H.264, so a deeper picture is encoded as a HEVC source would be.
        like = "hevc" if ten_bit else source_codec
        if note_cb and ten_bit and codec_for_source(source_codec) == "h264":
            note_cb("10-bit picture: re-encoded as HEVC, which keeps 10-bit")
        reencode_encoder = (
            software_encoder(codec_for_source(like)) if force_cpu else encoder_for_codec(like)
        )
        hw = family_for_encoder(reencode_encoder) != "software"
        if note_cb and odd_size and even_crop_filter(reencode_encoder):
            note_cb(odd_size_note(odd_size))
        if gpu_pools:
            pool = gpu_pools.get(family_for_encoder(reencode_encoder))
            if pool:
                gpu = pool.acquire_any()

    def _free_gpu() -> None:
        """Give the held slot back exactly once, however the encode ends."""
        nonlocal gpu
        if gpu is not None and pool:
            pool.release(gpu)
        gpu = None

    cmd = _build_toolbox_cmd(
        src,
        tmp,
        duration,
        trim_start=trim_start,
        trim_end=trim_end,
        audio_channel=audio_channel,
        rotate_deg=settings.get("rotate_deg"),
        normalize=settings.get("normalize", False),
        faststart=settings.get("faststart", False),
        sync_offset_ms=settings.get("sync_offset_ms"),
        source_codec=source_codec,
        force_video_reencode=force_video_reencode,
        copy_seek_start=nearest_kf,
        rebase_pts=rebase_pts,
        gpu=gpu,
        encoder=reencode_encoder,
        copy_seek_to=copy_seek_to,
        odd_size=odd_size is not None,
        ten_bit=ten_bit,
        plan=plan,
    )

    proc = None
    err_fd, err_path = tempfile.mkstemp(suffix=".log", prefix="toolbox_")
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=err_fd, text=True)
        os.close(err_fd)
        err_fd = -1

        # The watchdog kills a silent ffmpeg on cancel; the loop then ends and the check below
        # reports it, so a cancel never waits for the next progress line.
        with kill_on_cancel(proc, job_id):
            for line in iter(proc.stdout.readline, ""):
                if should_cancel(job_id):
                    proc.kill()
                    break

                line = line.strip()
                if line.startswith("out_time_ms=") and duration > 0 and progress_cb:
                    try:
                        ms = int(line.split("=")[1])
                        if ms > 0:
                            progress_cb(min(ms / 1_000_000 / duration, 0.99))
                    except (ValueError, IndexError):
                        pass

            proc.wait()

        if should_cancel(job_id):
            _cleanup(tmp)
            _cleanup(err_path)
            _free_gpu()
            return False, "Cancelled", None, False

        if proc.returncode != 0:
            stderr_text = _read_and_remove(err_path)
            _cleanup(tmp)
            if gpu is not None and pool and is_hwaccel_failure(stderr_text):
                if note_cb:
                    note_cb(f"{gpu.label}: hwaccel init failed, retrying on another device")
                failed_index = gpu.index
                pool.mark_degraded(gpu)
                _free_gpu()
                retry_gpu = pool.acquire_any(exclude=frozenset({failed_index}))
                retry_cmd = _build_toolbox_cmd(
                    src,
                    tmp,
                    duration,
                    trim_start=trim_start,
                    trim_end=trim_end,
                    audio_channel=audio_channel,
                    rotate_deg=settings.get("rotate_deg"),
                    normalize=settings.get("normalize", False),
                    faststart=settings.get("faststart", False),
                    sync_offset_ms=settings.get("sync_offset_ms"),
                    source_codec=source_codec,
                    force_video_reencode=force_video_reencode,
                    copy_seek_start=nearest_kf,
                    rebase_pts=rebase_pts,
                    gpu=retry_gpu,
                    encoder=reencode_encoder,
                    copy_seek_to=copy_seek_to,
                    odd_size=odd_size is not None,
                    ten_bit=ten_bit,
                    plan=plan,
                )
                retry_err_fd, retry_err_path = tempfile.mkstemp(suffix=".log", prefix="toolbox_")
                try:
                    retry_proc = subprocess.Popen(
                        retry_cmd, stdout=subprocess.PIPE, stderr=retry_err_fd, text=True
                    )
                    os.close(retry_err_fd)
                    with kill_on_cancel(retry_proc, job_id):
                        for line in iter(retry_proc.stdout.readline, ""):
                            if should_cancel(job_id):
                                retry_proc.kill()
                                break
                            line = line.strip()
                            if line.startswith("out_time_ms=") and duration > 0 and progress_cb:
                                try:
                                    ms = int(line.split("=")[1])
                                    if ms > 0:
                                        progress_cb(min(ms / 1_000_000 / duration, 0.99))
                                except (ValueError, IndexError):
                                    pass
                        retry_proc.wait()
                finally:
                    # A slot taken for the retry goes back on every path, a cancel included.
                    if retry_gpu is not None:
                        pool.release(retry_gpu)
                if should_cancel(job_id):
                    _cleanup(tmp)
                    _cleanup(retry_err_path)
                    return False, "Cancelled", None, False
                if retry_proc.returncode != 0:
                    retry_stderr = _read_and_remove(retry_err_path)
                    _cleanup(tmp)
                    message = (
                        retry_stderr[-512:]
                        if retry_stderr
                        else f"ffmpeg exit {retry_proc.returncode}"
                    )
                    return (False, gpu_failure_message(message) if hw else message, None, hw)
                _cleanup(retry_err_path)
            else:
                _free_gpu()
                message = stderr_text[-512:] if stderr_text else f"ffmpeg exit {proc.returncode}"
                return (False, gpu_failure_message(message) if hw else message, None, hw)
        else:
            _cleanup(err_path)
            _free_gpu()

        if trimming:
            # Stream copy keeps from the keyframe before; a delayed audio track, with no cut at
            # the end, makes the file longer by its delay.
            extra = _TRIM_KEYFRAME_TOLERANCE if trim_start > 0 else 0.0
            if trim_end <= 0:
                extra += max(0.0, (settings.get("sync_offset_ms") or 0) / 1000)
            written = media_length.packet_length(tmp, video=True, job_id=job_id)
            if should_cancel(job_id):
                _cleanup(tmp)
                return False, "Cancelled", None, False
            problem = media_length.trim_mismatch(
                duration, written, trim_start, trim_end, extra=extra
            )
            if problem:
                _cleanup(tmp)
                return False, problem, None, False

        file_props.copy_props(src, tmp)  # keep dates, mode, xattrs: not a "new" file to other apps
        move_aside = partial(back_up, SessionLocal, File) if keep_original else None
        if taken := replace_source(tmp, src, dst, move_aside):
            return False, taken, None, False
        return True, None, dst, False

    except Exception as e:
        if err_fd != -1:
            try:
                os.close(err_fd)
            except OSError:
                pass
        if proc:
            try:
                proc.kill()
                proc.wait()
            except Exception:
                pass
        _free_gpu()
        _cleanup(tmp)
        _cleanup(err_path)
        # Failed before or during the encode itself: a hardware encoder that could not start
        # (missing device, driver error) is still a GPU encode failure, and the error carries
        # the marker so the banner offers the CPU retry. Cancels return earlier and never land
        # here, so they are never marked.
        message = str(e)
        return (False, gpu_failure_message(message) if hw else message, None, hw)
    finally:
        shutil.rmtree(cover_dir, ignore_errors=True)


def run_toolbox_job(
    job_id: int,
    video_paths: list[str],
    settings: dict,
    keep_original: bool = True,
) -> None:
    from app.models.settings import get_setting

    db = SessionLocal()
    job = None
    try:
        job = db.get(Job, job_id)
        if not job:
            return

        job.status = JobStatus.RUNNING
        job.started_at = now()
        job.total_files = len(video_paths)
        db.commit()

        total = len(video_paths)
        # Per-GPU capacity — each detected device gets up to this many
        # concurrent files; total in-flight files scales with GPU count.
        per_device = max(1, int(get_setting(db, "max_concurrent_transcodes", "1")))

        fracs: dict[str, float] = {}
        fracs_lock = threading.Lock()
        log_q: _queue.SimpleQueue = _queue.SimpleQueue()
        completed = 0
        failed = 0
        was_cancelled = False
        gpu_failed_paths: list[str] = []

        arm_cancel(job_id)

        gpu_pools: dict[str, GpuPool] = {}
        for family in ("nvenc", "vaapi"):
            pool = GpuPool.build(family, per_device)
            if pool._devices:
                gpu_pools[family] = pool
        n_concurrent = (
            sum(per_device * len(p._devices) for p in gpu_pools.values())
            if gpu_pools
            else per_device
        )

        def make_progress_cb(path: str) -> Callable[[float], None]:
            def cb(frac: float) -> None:
                with fracs_lock:
                    fracs[path] = frac

            return cb

        def do_one(path: str) -> tuple[str, bool, str | None]:
            fname = os.path.basename(path)
            log_q.put(("info", f"Fixing: {fname}"))
            ok, err, final_path, gpu_failed = _toolbox_fix_one(
                path,
                settings,
                job_id,
                progress_cb=make_progress_cb(path),
                note_cb=lambda msg, level="info": log_q.put((level, msg)),
                keep_original=keep_original,
                gpu_pools=gpu_pools,
                force_cpu=bool(settings.get("force_cpu")),
            )
            with fracs_lock:
                fracs.pop(path, None)
                if gpu_failed:
                    gpu_failed_paths.append(path)
            if ok:
                _rescan_after_job(path, final_path)
            return path, ok, err

        def flush_to_db() -> None:
            while not log_q.empty():
                try:
                    level, msg = log_q.get_nowait()
                    log(db, job_id, msg, level)
                except _queue.Empty:
                    break
            with fracs_lock:
                in_flight = sum(fracs.values())
                active_names = [os.path.basename(p) for p in fracs.keys()]
            pct = (completed + in_flight) / total * 100 if total else 100.0
            job.progress = min(pct, 99.0)
            job.processed_files = completed
            job.current_file = " · ".join(active_names) if active_names else None
            db.commit()

        with _cf.ThreadPoolExecutor(max_workers=n_concurrent) as pool:
            future_map = {pool.submit(do_one, path): path for path in video_paths}
            pending = set(future_map)

            while pending:
                done, pending = _cf.wait(pending, timeout=2.0)

                if should_cancel(job_id):
                    was_cancelled = True
                    for f in pending:
                        f.cancel()
                    _cf.wait(pending)
                    pending = set()

                for fut in done:
                    try:
                        path, ok, err = fut.result()
                    except _cf.CancelledError:
                        continue
                    except Exception as exc:  # noqa: BLE001
                        # One file blowing up costs only itself (see run_compress_job).
                        path, ok, err = future_map[fut], False, str(exc) or type(exc).__name__
                    fname = os.path.basename(path)
                    if ok:
                        completed += 1
                        log_q.put(("info", f"Done: {fname}"))
                    elif err != "Cancelled":
                        failed += 1
                        log_q.put(("error", f"Failed: {fname} — {err}"))

                flush_to_db()

        clear_cancel(job_id)

        while not log_q.empty():
            try:
                level, msg = log_q.get_nowait()
                log(db, job_id, msg, level)
            except _queue.Empty:
                break

        job.settings = json.dumps(
            mark_gpu_failed(json.loads(job.settings or "{}"), gpu_failed_paths)
        )

        if was_cancelled:
            job.status = JobStatus.CANCELLED
            job.finished_at = now()
            job.current_file = f"{completed}/{total} done before cancel"
            db.commit()
            log(db, job_id, f"Toolbox fix cancelled — {completed} done, {failed} failed")
            return

        if failed > 0:
            job.error = f"{failed} of {total} file(s) failed"
        job.status = JobStatus.FAILED if (failed > 0 and completed == 0) else JobStatus.COMPLETED
        job.progress = 100.0
        job.finished_at = now()
        job.current_file = f"{completed}/{total} fixed"
        db.commit()
        log(db, job_id, f"Toolbox fix complete — {completed} succeeded, {failed} failed")

    except Exception as exc:
        fail_job(db, job, exc)
    finally:
        db.close()
