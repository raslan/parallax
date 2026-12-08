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
from typing import NamedTuple

from app.database import SessionLocal
from app.models.file import File
from app.models.job import Job, JobStatus
from app.services import file_props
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
from app.services.encoder import (
    _get_encoders,
    family_for_encoder,
    hw_init_args,
    hw_upload_filter,
)
from app.services.gpu_pool import GPUDevice, GpuPool, is_hwaccel_failure
from app.services.originals_common import back_up
from app.services.retry_cpu import gpu_failure_message, mark_gpu_failed
from app.services.scanner import _int_or_none, is_cover_art, rescan_file
from app.services.stats import note_bytes
from app.services.stream_cache import WEB_SAFE_AUDIO_CODECS

_NEEDS_REMUX = {".webm", ".flv", ".avi", ".wmv"}

# Containers that cannot hold what Matroska can: no attachments (fonts, cover files) and only text
# subtitles (stored as mov_text).
_MP4_FAMILY = {".mp4", ".m4v", ".mov"}
_MP4_TEXT_SUBS = {"subrip", "srt", "ass", "ssa", "webvtt", "mov_text", "text"}
# The data tracks (by codec tag) ffmpeg writes back whole. Any other either fails the mux ("Could
# not find tag for codec none") or, in .mov, is written without its description and is unreadable.
_DATA_TAGS = {".mp4": {"gpmd"}, ".mov": {"gpmd", "tmcd"}}
# Where a cover picture can go. ffmpeg's MOV muxer takes an attached picture and writes nothing.
_ATTACHED_PIC_EXTS = {".mp4", ".m4v"}
_ATTACHMENT_EXTS = {".mkv"}
COVER_EXTS = _ATTACHED_PIC_EXTS | _ATTACHMENT_EXTS

# codec_name -> (file extension, MIME type) of a cover picture.
_PICTURE_TYPES = {
    "mjpeg": (".jpg", "image/jpeg"),
    "png": (".png", "image/png"),
    "bmp": (".bmp", "image/bmp"),
    "gif": (".gif", "image/gif"),
    "webp": (".webp", "image/webp"),
}


AUDIO_MODES = ("auto", "copy", "reencode")
# AAC bitrate per quality for a stereo track; a surround track gets double (a 5.1 mix at 192k
# sounds worse than the stereo one at the same rate).
AUDIO_QUALITY_KBPS: dict[str, int] = {"low": 128, "medium": 192, "high": 256}
# Source codecs that carry no bitrate worth matching: re-encoding them is never an up-conversion.
_LOSSLESS_AUDIO = {"flac", "alac", "truehd", "mlp", "wavpack", "tta"}

# mkvmerge writes size statistics onto each Matroska track. Metadata is carried over, so a stream
# that is re-encoded would keep its OLD bitrate, byte count and frame count (a 256k track now at
# 128k still says BPS=256000, and the scan trusts that tag). Cleared on re-encoded streams only; a
# copied stream's statistics are still true.
_STALE_STATS_TAGS = (
    "BPS",
    "DURATION",
    "NUMBER_OF_FRAMES",
    "NUMBER_OF_BYTES",
    "_STATISTICS_TAGS",
    "_STATISTICS_WRITING_APP",
    "_STATISTICS_WRITING_DATE_UTC",
)


def _clear_stale_stats(kind: str, ordinal: int) -> list[str]:
    """ffmpeg args that drop the statistics tags of one output stream (`kind` is `v` or `a`)."""
    return [a for tag in _STALE_STATS_TAGS for a in (f"-metadata:s:{kind}:{ordinal}", f"{tag}=")]


class AudioOptions(NamedTuple):
    """What the user picked for audio on the Compress page.

    `auto` copies every track the browser can play and re-encodes the rest to AAC, `copy` never
    touches audio, `reencode` converts every track to AAC (a track already at or under the target
    is copied, so audio is never up-converted). `stereo` also folds surround tracks to two channels.
    """

    mode: str = "auto"
    quality: str = "medium"
    stereo: bool = False


def audio_target_kbps(quality: str, channels: int | None) -> int:
    base = AUDIO_QUALITY_KBPS.get(quality, AUDIO_QUALITY_KBPS["medium"])
    return base * 2 if channels and channels > 2 else base


def _audio_choice(s: dict, opts: AudioOptions, force: bool) -> tuple[int | None, int | None]:
    """What to do with one audio stream: `(kbps, channels)` to encode as AAC, or `(None, None)`
    to copy it. `force` means the container is changing and every track is converted."""
    mode = "reencode" if force else opts.mode
    codec = (s.get("codec_name") or "").lower()
    if mode == "copy":
        return None, None
    if mode == "auto" and codec in WEB_SAFE_AUDIO_CODECS:
        return None, None
    src_ch = s.get("channels")
    out_ch = 2 if opts.stereo and src_ch and src_ch > 2 else src_ch
    target = audio_target_kbps(opts.quality, out_ch)
    # Round half up, as the frontend's Math.round does (Python's round() goes to even).
    src_kbps = int(s["bit_rate"] / 1000 + 0.5) if s.get("bit_rate") else None
    if mode == "reencode" and not force:
        # Already AAC at or under the target (a re-encode could only lower its quality).
        if codec == "aac" and src_kbps and src_kbps <= target * 1.15 and out_ch == src_ch:
            return None, None
    if src_kbps and codec not in _LOSSLESS_AUDIO:
        target = min(target, src_kbps)
    return target, (out_ch if out_ch != src_ch else None)


def _is_ten_bit(pix_fmt: str | None) -> bool:
    """True for a pixel format deeper than 8 bits (`yuv420p10le`, `p010le`, `yuv420p12le`...)."""
    return bool(pix_fmt) and bool(re.search(r"(?:10|12|14|16)(?:le|be)?$|^p01[026]", pix_fmt))


def _has_ten_bit_video(streams: list[dict] | None) -> bool:
    """Whether the picture (not a cover) of a probed file is deeper than 8 bits."""
    return any(
        s.get("codec_type") == "video" and not s.get("cover") and s.get("ten_bit")
        for s in streams or []
    )


def _odd_picture(streams: list[dict] | None) -> str | None:
    """`WxH` of the picture (not a cover) when a side of it is odd, else None."""
    for s in streams or []:
        if s.get("codec_type") == "video" and not s.get("cover"):
            width, height = s.get("width"), s.get("height")
            if width and height and (width % 2 or height % 2):
                return f"{width}x{height}"
    return None


def even_crop_filter(encoder: str) -> str | None:
    """The filter that lets `encoder` write an odd-sized picture, by dropping the last pixel column
    or row (no resampling); None for an encoder that needs none."""
    if encoder in ("libx264", "libx265", "hevc_nvenc"):
        # With `exact` off, crop rounds down only as far as the source's chroma subsampling needs:
        # a 4:4:4 picture keeps every pixel.
        return "crop=iw:ih:0:0"
    if encoder in ("hevc_vaapi", "hevc_qsv"):
        # These upload 4:2:0 whatever the source is, and would pad an odd side by one pixel.
        return "crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0"
    return None


def odd_size_note(size: str) -> str:
    return f"{size} picture: an odd side the encoder cannot write loses its last row or column"


def _probe_streams(path: str) -> list[dict] | None:
    """Every stream of `path` as `{index, codec_type, codec_name, cover}`, or None when ffprobe
    fails (the caller then plans without per-stream knowledge). `cover` marks a picture that
    ffprobe lists as video (see `scanner.is_cover_art`)."""
    try:
        result = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "stream=index,codec_type,codec_name,codec_tag_string,channels,bit_rate,pix_fmt"
                ",width,height"
                ":stream_tags=mimetype,filename,title,timecode,BPS:stream_disposition=attached_pic",
                "-of",
                "json",
                path,
            ],
            capture_output=True,
            text=True,
            timeout=30,
        )
        if result.returncode != 0:
            return None
        return [
            {
                "index": s.get("index"),
                "codec_type": s.get("codec_type"),
                "codec_name": s.get("codec_name"),
                "tag": s.get("codec_tag_string"),
                "cover": is_cover_art(s),
                "titled": any(str(k).lower() == "title" for k in (s.get("tags") or {})),
                "tags": {str(k).lower(): v for k, v in (s.get("tags") or {}).items()},
                "chapter_track": s.get("codec_type") == "data"
                and s.get("codec_tag_string") == "text",
                "channels": s.get("channels"),
                "ten_bit": _is_ten_bit(s.get("pix_fmt")),
                "width": _int_or_none(s.get("width")),
                "height": _int_or_none(s.get("height")),
                # MKV muxers often leave the stream's own bit_rate out and write a BPS tag.
                "bit_rate": _int_or_none(s.get("bit_rate"))
                or _int_or_none(
                    {k.lower(): v for k, v in (s.get("tags") or {}).items()}.get("bps")
                ),
            }
            for s in json.loads(result.stdout).get("streams", [])
        ]
    except Exception:
        return None


def extract_covers(path: str, streams: list[dict] | None, folder: str) -> list[str]:
    """Writes each cover picture of `path` into `folder`, byte for byte, and records the file as
    the stream's `cover_file`. Returns a warning for each one that could not be read.

    Needed for Matroska: ffmpeg writes a mapped cover as an ordinary one-frame video track, which
    the next cut empties. Only `-attach` with the picture's own file keeps it an attachment.
    """
    notes: list[str] = []
    for s in streams or []:
        if s["codec_type"] != "video" or not s["cover"]:
            continue
        ext = _PICTURE_TYPES.get(s["codec_name"], ("", ""))[0]
        out = os.path.join(folder, f"cover{s['index']}{ext}")
        try:
            subprocess.run(
                ["ffmpeg", "-v", "error", "-nostdin", "-y", "-i", path]
                + ["-map", f"0:{s['index']}", "-c", "copy", "-frames:v", "1"]
                + ["-f", "image2", "-update", "1", out],
                capture_output=True,
                timeout=60,
            )
        except (OSError, subprocess.TimeoutExpired):
            pass  # reported below, as a missing file
        if os.path.isfile(out) and os.path.getsize(out):
            s["cover_file"] = out
        else:
            notes.append(f"cover picture stream {s['index']} could not be read")
    return notes


def cover_attach_args(covers: list[dict], first: int = 0) -> list[str]:
    """ffmpeg args that attach extracted covers to a Matroska output. `first` is how many
    attachments are mapped ahead of them."""
    args: list[str] = []
    for n, s in enumerate(covers):
        ext, mimetype = _PICTURE_TYPES.get(s["codec_name"], ("", "application/octet-stream"))
        tags = s.get("tags") or {}
        spec = f"-metadata:s:t:{first + n}"
        args += ["-attach", s["cover_file"]]
        args += [spec, f"mimetype={tags.get('mimetype') or mimetype}"]
        args += [spec, f"filename={tags.get('filename') or f'cover{ext}'}"]
        if tags.get("title"):
            args += [spec, f"title={tags['title']}"]
    return args


class StreamPlan(NamedTuple):
    map_args: list[str]
    stream_args: list[str]  # per-stream args: mov_text, attached_pic, `-attach` for a cover
    video_ordinals: list[int]  # which output video streams are the picture, to be re-encoded
    notes: list[str]  # what was converted or left out, for the job log
    info: list[str] = []  # what happens to each audio track, for the job log
    # AAC kbps for every audio track, only when the streams could not be read (a per-track plan
    # is impossible then); None means copy.
    audio_kbps: int | None = None
    # A mapped video stream may be a cover, so video options must name `video_ordinals`.
    has_cover: bool = False


def _plan_streams(
    out_ext: str,
    streams: list[dict] | None,
    audio: AudioOptions | None = None,
    force_audio: bool = False,
    audio_input: int = 0,
) -> StreamPlan:
    """Which streams the output keeps and which of them get encoded (Compress and Toolbox).

    Only what was picked changes, so every video, audio and subtitle stream and every
    attachment is mapped, with chapters, metadata and dispositions riding along (`-map_metadata`,
    `-map_chapters` in the command). Only the real picture is encoded: a cover picture is never
    encoded, and `video_ordinals` says which output video streams are the real ones. A Matroska
    output takes a cover with `cover_file` (`extract_covers`) as an attachment, not a mapped
    stream. Streams the target container cannot hold are left out, and each is named in `notes`.
    `audio_input` is the ffmpeg input the audio tracks come from.
    """
    mp4 = out_ext in _MP4_FAMILY
    audio = audio or AudioOptions()
    if streams is None:
        maps = ["-map", "0:v", "-map", "0:a?"] + ([] if mp4 else ["-map", "0:s?", "-map", "0:t?"])
        notes = ["subtitles and attachments left out: the file's streams could not be read"]
        # Without the tracks nothing can be judged, so only an explicit re-encode (or a changed
        # container) converts, and every track alike.
        kbps = (
            audio_target_kbps(audio.quality, None)
            if force_audio or audio.mode == "reencode"
            else None
        )
        return StreamPlan(maps, [], [0], notes if mp4 else [], [], kbps, has_cover=True)

    maps: list[str] = []
    notes: list[str] = []
    info: list[str] = []
    stream_args: list[str] = []
    audios = 0
    ordinals: list[int] = []
    videos = 0
    titled = 0
    mov_text = False
    has_cover = False
    attached: list[dict] = []  # covers a Matroska output takes with `-attach`
    attachments = 0
    timecode = any(
        s["codec_type"] == "video" and "timecode" in (s.get("tags") or {}) for s in streams
    )
    for s in streams:
        kind, idx, codec = s["codec_type"], s["index"], s["codec_name"]
        keep = True
        if kind == "video" and s["cover"]:
            if out_ext in _ATTACHED_PIC_EXTS:
                # MP4 holds a cover only as an attached picture; a Matroska cover.jpg is not one.
                stream_args += [f"-disposition:v:{videos}", "attached_pic"]
                has_cover = True
            elif out_ext not in _ATTACHMENT_EXTS:
                keep = False
                notes.append(f"cover picture stream {idx} left out: {out_ext} cannot hold it")
            elif s.get("cover_file"):
                keep = False
                attached.append(s)
            else:
                has_cover = True
        elif kind == "video":
            ordinals.append(videos)
        elif kind == "audio":
            kbps, channels = _audio_choice(s, audio, force_audio)
            if kbps:
                stream_args += [f"-c:a:{audios}", "aac", f"-b:a:{audios}", f"{kbps}k"]
                if channels:
                    stream_args += [f"-ac:a:{audios}", str(channels)]
                stream_args += _clear_stale_stats("a", audios)
                info.append(
                    f"audio stream {idx} ({codec}, {s.get('channels') or '?'} ch) re-encoded to"
                    f" AAC {kbps}k" + (f" in {channels} ch" if channels else "")
                )
            audios += 1
        elif kind == "subtitle" and mp4:
            if codec in _MP4_TEXT_SUBS:
                mov_text = True
                if codec != "mov_text":
                    notes.append(
                        f"subtitle stream {idx} ({codec}) converted to mov_text: styling is lost"
                    )
            else:
                keep = False
                notes.append(
                    f"subtitle stream {idx} ({codec}) left out: {out_ext} cannot hold it"
                    " (use .mkv to keep it)"
                )
        elif kind == "attachment" and out_ext not in _ATTACHMENT_EXTS:
            keep = False
            notes.append(f"attachment stream {idx} left out: {out_ext} cannot hold it")
        elif kind == "data" and s.get("chapter_track"):
            # MP4's chapter track: the muxer writes a new one from `-map_chapters`, so copying
            # this too would add another on every compress.
            keep = False
        elif kind == "data" and s.get("tag") not in _DATA_TAGS.get(out_ext, ()):
            keep = False
            # The .mp4 muxer writes a timecode track of its own from the picture's timecode.
            if not (out_ext == ".mp4" and s.get("tag") == "tmcd" and timecode):
                notes.append(
                    f"data stream {idx} ({s.get('tag')}) left out: it cannot be written to"
                    f" {out_ext}"
                )
        elif kind not in ("video", "audio", "subtitle", "attachment", "data"):
            keep = False
            notes.append(f"{kind} stream {idx} left out: {out_ext} cannot hold it")
        if keep:
            maps += ["-map", f"{audio_input if kind == 'audio' else 0}:{idx}"]
            videos += kind == "video"
            attachments += kind == "attachment"
            titled += mp4 and kind in ("audio", "subtitle") and s.get("titled", False)
    if titled:
        # MP4 keeps a stream's language but has no field for its title ("English", "Commentary").
        notes.append(f"{titled} track title(s) cannot be kept in {out_ext} (languages are kept)")
    if mov_text:
        stream_args += ["-c:s", "mov_text"]
    stream_args += cover_attach_args(attached, first=attachments)
    return StreamPlan(maps, stream_args, ordinals or [0], notes, info, has_cover=has_cover)


# Long-standing resolution-name convention: the number names the SHORT side in
# landscape orientation (1080p = 1920x1080, height 1080 is the short side; 4K =
# 3840x2160, height 2160 is the short side). Applied to whichever side is
# actually shorter so portrait/vertical sources are capped correctly too.
RESOLUTION_PRESETS: dict[str, int] = {
    "2160": 2160,
    "1440": 1440,
    "1080": 1080,
    "720": 720,
    "480": 480,
}


def _scale_filter(src_w: int | None, src_h: int | None, max_resolution: int | None) -> str | None:
    """ffmpeg -vf value capping the short side at max_resolution, or None if no downscale needed."""
    if not max_resolution or not src_w or not src_h:
        return None
    short_side = min(src_w, src_h)
    if short_side <= max_resolution:
        return None
    # scale=W:H, -2 keeps the free dimension even (required by most encoders).
    if src_w >= src_h:  # landscape or square — height is the short side
        return f"scale=-2:{max_resolution}"
    return f"scale={max_resolution}:-2"  # portrait — width is the short side


def get_resolution_presets() -> list[dict]:
    return [
        {"id": "original", "label": "Original", "max_short_side": None},
        {"id": "2160", "label": "4K", "max_short_side": 2160},
        {"id": "1440", "label": "1440p", "max_short_side": 1440},
        {"id": "1080", "label": "1080p", "max_short_side": 1080},
        {"id": "720", "label": "720p", "max_short_side": 720},
        {"id": "480", "label": "480p", "max_short_side": 480},
    ]


def _get_av1_encoder() -> str | None:
    enc = _get_encoders().get("av1", "libsvtav1")
    return enc if enc else None


def get_available_codecs() -> list[dict]:
    encoders = _get_encoders()
    codecs = [
        {
            "id": "h264",
            "label": "H.264",
            "encoder": encoders["h264"],
            "default_crf": 23,
            "crf_min": 0,
            "crf_max": 51,
            "description": "Widest compatibility, moderate compression",
        },
        {
            "id": "hevc",
            "label": "HEVC (H.265)",
            "encoder": encoders["hevc"],
            "default_crf": 28,
            "crf_min": 0,
            "crf_max": 51,
            "description": "~40-50% smaller than H.264 at same quality",
        },
    ]
    av1 = _get_av1_encoder()
    if av1:
        codecs.append(
            {
                "id": "av1",
                "label": "AV1",
                "encoder": av1,
                "default_crf": 35,
                "crf_min": 0,
                "crf_max": 63,
                "description": "~50-60% smaller than H.264, slower to encode",
            }
        )
    return codecs


# The page's quality number is NVENC-equivalent. QSV and VAAPI use scales of their own, which sit
# lower at the same look.
_NATIVE_QUALITY_OFFSET = {"qsv": -7, "vaapi": -6}


def _native_quality(family: str, setting: int) -> int:
    # Never 0: QSV reads global_quality 0 as "rate control off" and VAAPI reads qp 0 as unset.
    return min(max(setting + _NATIVE_QUALITY_OFFSET[family], 1), 51)


def _resolve_encoder(codec: str) -> str:
    encoders = _get_encoders()
    if codec == "h264":
        return encoders["h264"]
    if codec == "hevc":
        return encoders["hevc"]
    return _get_av1_encoder() or "libsvtav1"


def _encoder_args(
    encoder: str, codec: str, crf: int, speed: str, gpu: GPUDevice | None
) -> list[str]:
    """Per-encoder quality/speed args for `-c:v` — shared by Compress and Splice."""
    if encoder in ("h264_nvenc", "hevc_nvenc"):
        nvenc_preset = {"slow": "p7", "medium": "p5", "fast": "p3"}.get(speed, "p5")
        args = ["-c:v", encoder, "-rc:v", "vbr", "-cq:v", str(crf), "-preset", nvenc_preset]
        if gpu:
            args += ["-gpu", gpu.index]
        return args
    if encoder in ("h264_qsv", "hevc_qsv"):
        # The page's quality number is NVENC-equivalent; QSV's own scale sits lower. No speed
        # choice: "medium" is the preset the size model was measured on.
        native = _native_quality("qsv", crf)
        return ["-c:v", encoder, "-global_quality", str(native), "-preset", "medium"]
    if encoder in ("h264_vaapi", "hevc_vaapi"):
        return ["-c:v", encoder, "-rc_mode", "CQP", "-qp", str(_native_quality("vaapi", crf))]
    if encoder == "libsvtav1":
        svt_preset = {"slow": "4", "medium": "8", "fast": "10"}.get(speed, "8")
        return ["-c:v", encoder, "-crf", str(crf), "-preset", svt_preset]
    if encoder == "libaom-av1":
        return ["-c:v", encoder, "-crf", str(crf), "-b:v", "0", "-cpu-used", "4"]
    return ["-c:v", encoder, "-crf", str(crf), "-preset", speed]


def per_stream_encoder_args(enc_args: list[str], specs: list[str]) -> list[str]:
    """`_encoder_args` with its `-c:v` set once per stream specifier (`v` or `v:K`), so a cover
    picture mapped beside the real one is left to be copied."""
    at = enc_args.index("-c:v")
    encoder = enc_args[at + 1]
    return [
        *enc_args[:at],
        *(a for spec in specs for a in (f"-c:{spec}", encoder)),
        *enc_args[at + 2 :],
    ]


def _build_compress_cmd(
    input_path: str,
    output_path: str,
    codec: str,
    crf: int,
    speed: str,
    audio_kbps: int | None = None,
    gpu: GPUDevice | None = None,
    vf: str | None = None,
    map_args: list[str] | None = None,
    stream_args: list[str] | None = None,
    video_ordinals: list[int] | None = None,
    encoder: str | None = None,
    ten_bit: bool = False,
    odd_size: bool = False,
) -> list[str]:
    """`ten_bit`: the source picture is deeper than 8 bits. QSV and VAAPI then upload p010 frames
    for a HEVC target, so the output keeps its depth, colour tags and HDR data.

    `odd_size`: a side of the source picture is odd. A scale in `vf` already ends on even sides,
    and NVENC jobs then decode on the CPU."""
    encoder = encoder or _resolve_encoder(codec)
    if odd_size and not vf:
        vf = even_crop_filter(encoder)

    nvenc = encoder in ("h264_nvenc", "hevc_nvenc")
    vaapi = encoder in ("h264_vaapi", "hevc_vaapi")
    qsv = encoder in ("h264_qsv", "hevc_qsv")
    is_hevc = codec == "hevc"
    if ten_bit and encoder == "h264_nvenc":
        # NVENC has no 10-bit H.264 and fails on such frames (QSV and VAAPI upload 8-bit below).
        vf = f"{vf},format=yuv420p" if vf else "format=yuv420p"

    # Without -hwaccel, decode stays on CPU even though the encoder is GPU —
    # visible in nvidia-smi as one active ffmpeg process while decode (esp.
    # AV1 source) bottlenecks the whole pipeline on CPU threads.
    # When a scale or crop filter is active, frames must land in system memory for
    # libavfilter's (CPU) filter to read them, so -hwaccel_output_format is
    # skipped — decode is still hardware-accelerated, just not zero-copy into
    # the encoder. Without it, decoded frames come out in system memory already.
    # NVDEC hands out an odd size rounded up to even (the extra row or column is not picture)
    # before any filter could see it, so an odd source is decoded on the CPU.
    if nvenc and not odd_size:
        hwaccel_args = ["-hwaccel", "cuda"]
        if not vf:
            hwaccel_args += ["-hwaccel_output_format", "cuda"]
        if gpu:
            hwaccel_args += ["-hwaccel_device", gpu.index]
    elif (vaapi or qsv) and gpu:
        # QSV and VAAPI decode on the CPU and upload frames to the device just before the encoder
        # (the arguments the size model was measured with); `-hwaccel` decode would need the
        # filters to run on hardware frames too.
        family = "qsv" if qsv else "vaapi"
        hwaccel_args = hw_init_args(family, gpu.index)
        upload = hw_upload_filter(family, ten_bit and is_hevc)
        vf = f"{vf},{upload}" if vf else upload
    else:
        hwaccel_args = []

    # Only the real picture is encoded: the encoder, scale filter and tag are set per output video
    # stream (`:K`), so a cover picture mapped beside it is copied through untouched. Splice
    # shares `_encoder_args` and keeps its plain `-c:v`.
    ordinals = video_ordinals or [0]
    video_args = per_stream_encoder_args(
        _encoder_args(encoder, codec, crf, speed, gpu), [f"v:{k}" for k in ordinals]
    )

    # MP4/M4V/MOV containers require the hvc1 tag to signal HEVC; without it
    # the muxer rejects the stream ("codec not currently supported in container").
    out_ext = os.path.splitext(output_path)[1].lower()
    tag_args = (
        [a for k in ordinals for a in (f"-tag:v:{k}", "hvc1")]
        if is_hevc and out_ext in _MP4_FAMILY
        else []
    )

    # Per-track audio choices come in `stream_args` (`-c:a:K`, more specific, so they win); this is
    # the default for every other track, or for all of them when the tracks could not be read.
    audio_args = ["-c:a", "aac", "-b:a", f"{audio_kbps}k"] if audio_kbps else ["-c:a", "copy"]
    filter_args = [a for k in ordinals for a in (f"-filter:v:{k}", vf)] if vf else []
    filter_args += [a for k in ordinals for a in _clear_stale_stats("v", k)]

    return [
        "ffmpeg",
        "-y",
        *hwaccel_args,
        "-i",
        input_path,
        *(map_args or ["-map", "0"]),
        "-map_metadata",
        "0",
        "-map_chapters",
        "0",
        "-c",
        "copy",
        *video_args,
        # ffmpeg lets the LAST matching option win, whatever its specifier, so the all-audio
        # default goes first and the per-track `-c:a:K` choices in `stream_args` after it.
        *audio_args,
        *(stream_args or []),
        *filter_args,
        *tag_args,
        "-progress",
        "pipe:1",
        "-nostats",
        output_path,
    ]


def _compress_one(
    file_path: str,
    codec: str,
    crf: int,
    speed: str,
    job_id: int,
    progress_cb: Callable[[float], None] | None = None,
    keep_original: bool = True,
    gpu: GPUDevice | None = None,
    max_resolution: int | None = None,
    note_cb: Callable[[str, str], None] | None = None,
    audio: AudioOptions | None = None,
    encoder: str | None = None,
) -> tuple[bool, str | None, str | None, bool]:
    """Compress one file in-place. Returns (success, error_msg, final_path, gpu_failed).

    final_path is the file's path after compression — usually unchanged, but
    differs from the input path when the container changed (e.g. .webm -> .mkv,
    .m4v -> .mp4 for HEVC/AV1 tagging). None when the compress failed.

    `gpu_failed` is True only when a hardware encoder was in use, the run failed, and it was
    not a cancel; the error then starts with `GPU_FAILED_PREFIX` so the UI offers a CPU retry.
    """
    if should_cancel(job_id):
        return False, "Cancelled", None, False
    src = file_path
    base, ext = os.path.splitext(src)
    # .m4v uses the restrictive ipod muxer which rejects HEVC/AV1 regardless of tags.
    # Force to .mp4 (standard mp4 muxer) so -tag:v hvc1 can do its job.
    _IPOD_EXTS = {".m4v"}
    if codec in ("hevc", "av1") and ext.lower() in _IPOD_EXTS:
        out_ext = ".mp4"
        changing_container = True
    elif ext.lower() in _NEEDS_REMUX:
        out_ext = ".mkv"
        changing_container = True
    else:
        out_ext = ext.lower() or ".mkv"
        changing_container = False
    tmp = temp_sibling_path(src, out_ext, "compressing")
    dst = src if out_ext == ext.lower() else (base + out_ext)
    if taken := output_name_taken(src, dst):
        return False, taken, None, False

    # A changed container converts every audio track (as before), whatever the user picked.
    streams = _probe_streams(src)
    cover_dir = tempfile.mkdtemp(prefix="covers_")  # removed after the encode
    unread = extract_covers(src, streams, cover_dir) if out_ext in _ATTACHMENT_EXTS else []
    plan = _plan_streams(out_ext, streams, audio, force_audio=changing_container)
    if note_cb:
        for line in plan.info:
            note_cb("info", line)
        for note in unread + plan.notes:
            note_cb("warning", note)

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
        )
        if probe.stdout.strip():
            duration = float(probe.stdout.strip().split("\n")[0])
    except Exception:
        pass

    src_w: int | None = None
    src_h: int | None = None
    if max_resolution:
        try:
            dim_probe = subprocess.run(
                [
                    "ffprobe",
                    "-v",
                    "quiet",
                    "-select_streams",
                    "v:0",
                    "-show_entries",
                    "stream=width,height",
                    "-print_format",
                    "csv=p=0",
                    src,
                ],
                capture_output=True,
                text=True,
                timeout=30,
            )
            parts = dim_probe.stdout.strip().split("\n")[0].split(",")
            if len(parts) == 2:
                src_w, src_h = int(parts[0]), int(parts[1])
        except Exception:
            pass
    vf = _scale_filter(src_w, src_h, max_resolution)

    proc = None
    err_fd, err_path = tempfile.mkstemp(suffix=".log", prefix="compress_")
    enc = encoder or _resolve_encoder(codec)
    hw = family_for_encoder(enc) != "software"
    odd = _odd_picture(streams)
    if note_cb and odd and not vf and even_crop_filter(enc):
        note_cb("warning", odd_size_note(odd))
    if note_cb and hw and enc.startswith("h264") and _has_ten_bit_video(streams):
        note_cb("warning", "10-bit picture: GPU H.264 writes 8-bit (HEVC keeps 10-bit)")
    try:
        proc = subprocess.Popen(
            _build_compress_cmd(
                src,
                tmp,
                codec,
                crf,
                speed,
                audio_kbps=plan.audio_kbps,
                gpu=gpu,
                vf=vf,
                map_args=plan.map_args,
                stream_args=plan.stream_args,
                video_ordinals=plan.video_ordinals,
                encoder=enc,
                ten_bit=_has_ten_bit_video(streams),
                odd_size=odd is not None,
            ),
            stdout=subprocess.PIPE,
            stderr=err_fd,
            text=True,
        )
        os.close(err_fd)
        err_fd = -1

        # The watchdog kills a silent ffmpeg on cancel (a stuck encoder prints no progress line,
        # so the check in the loop alone would never run); the loop then ends at EOF.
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
            return False, "Cancelled", None, False

        if proc.returncode != 0:
            stderr_text = _read_and_remove(err_path)
            _cleanup(tmp)
            message = stderr_text[-512:] if stderr_text else f"ffmpeg exit {proc.returncode}"
            return (False, gpu_failure_message(message) if hw else message, None, hw)

        _cleanup(err_path)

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
        _cleanup(tmp)
        _cleanup(err_path)
        # Failed before or during the encode itself: a hardware encoder that could not even
        # start (missing device, driver error) is still a GPU encode failure, and the error
        # must carry the marker so the banner can offer the CPU retry.
        message = str(e)
        return (False, gpu_failure_message(message) if hw else message, None, hw)
    finally:
        shutil.rmtree(cover_dir, ignore_errors=True)


def _cleanup(path: str) -> None:
    try:
        if os.path.exists(path):
            os.remove(path)
    except OSError:
        pass


def _read_and_remove(path: str) -> str:
    try:
        with open(path) as f:
            text = f.read()
        os.remove(path)
        return text
    except OSError:
        return ""


def _rescan_after_job(original_path: str, final_path: str) -> None:
    """Re-probe one file right after a successful compress, on its own DB session.

    Called from a worker thread inside the job's thread pool — must not touch the
    job runner's own `db` session, which is only safe on the main job-loop thread.
    `final_path` can differ from `original_path` when the compress changed the
    container (e.g. .webm -> .mkv); the DB row is repointed at the new path first.
    """
    rescan_db = SessionLocal()
    try:
        file_obj = rescan_db.query(File).filter(File.path == original_path).first()
        if not file_obj:
            return
        if final_path != original_path:
            file_obj.path = final_path
            file_obj.filename = os.path.basename(final_path)
            file_obj.extension = os.path.splitext(final_path)[1].lower().lstrip(".")
            rescan_db.commit()
        rescan_file(rescan_db, file_obj)
    except Exception:
        pass
    finally:
        rescan_db.close()


def run_compress_job(
    job_id: int,
    video_paths: list[str],
    codec: str,
    crf: int,
    speed: str,
    keep_original: bool = True,
    max_resolution: int | None = None,
    audio: AudioOptions | None = None,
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

        # Shared state — accessed from worker threads under lock
        fracs: dict[str, float] = {}
        fracs_lock = threading.Lock()
        log_q: _queue.SimpleQueue = _queue.SimpleQueue()
        completed = 0
        failed = 0
        was_cancelled = False
        gpu_failed_paths: list[str] = []

        arm_cancel(job_id)

        encoder = _resolve_encoder(codec)
        family = family_for_encoder(encoder)
        gpu_pool = (
            GpuPool.build(family, per_device) if family in ("nvenc", "qsv", "vaapi") else None
        )
        n_concurrent = (
            per_device * len(gpu_pool._devices) if gpu_pool and gpu_pool._devices else per_device
        )

        def make_progress_cb(path: str) -> Callable[[float], None]:
            def cb(frac: float) -> None:
                with fracs_lock:
                    fracs[path] = frac

            return cb

        def do_one(path: str) -> tuple[str, bool, str | None]:
            fname = os.path.basename(path)
            log_q.put(("info", f"Compressing: {fname}"))
            try:
                src_size = os.path.getsize(path)
            except OSError:
                src_size = 0
            gpu = gpu_pool.acquire_any() if gpu_pool else None
            try:
                ok, err, final_path, gpu_failed = _compress_one(
                    path,
                    codec,
                    crf,
                    speed,
                    job_id,
                    progress_cb=make_progress_cb(path),
                    keep_original=keep_original,
                    gpu=gpu,
                    max_resolution=max_resolution,
                    audio=audio,
                    encoder=encoder,
                    # Only the first try reports what it left out; the retry would repeat it.
                    note_cb=lambda level, msg: log_q.put((level, f"{fname}: {msg}")),
                )
                if not ok and gpu is not None and is_hwaccel_failure(err or ""):
                    log_q.put(
                        (
                            "error",
                            f"{gpu.label}: hwaccel init failed, retrying {fname} on another device",
                        )
                    )
                    failed_index = gpu.index
                    gpu_pool.mark_degraded(gpu)
                    gpu_pool.release(gpu)
                    gpu = None  # released: the finally below must not release it twice
                    gpu = gpu_pool.acquire_any(exclude=frozenset({failed_index}))
                    ok, err, final_path, gpu_failed = _compress_one(
                        path,
                        codec,
                        crf,
                        speed,
                        job_id,
                        progress_cb=make_progress_cb(path),
                        keep_original=keep_original,
                        gpu=gpu,
                        max_resolution=max_resolution,
                        audio=audio,
                        encoder=encoder,
                    )
            finally:
                # Whatever happens, a held slot goes back, or the next file waits for it forever.
                if gpu is not None:
                    gpu_pool.release(gpu)
            with fracs_lock:
                fracs.pop(path, None)
                if gpu_failed:
                    gpu_failed_paths.append(path)
            if ok and final_path:
                _rescan_after_job(path, final_path)
                try:
                    note_bytes(job_id, src_size, os.path.getsize(final_path))
                except OSError:
                    pass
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
                    # Cancel futures that haven't started yet
                    for f in pending:
                        f.cancel()
                    # Wait for already-running futures (they kill their ffmpeg process)
                    _cf.wait(pending)
                    pending = set()

                for fut in done:
                    try:
                        path, ok, err = fut.result()
                    except _cf.CancelledError:
                        continue
                    except Exception as exc:  # noqa: BLE001
                        # One file blowing up costs only itself. Letting it escape would leave
                        # this loop, and the pool would then run every queued file before the
                        # job could fail, with nothing left to see a cancel.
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

        # Drain any remaining log messages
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
            log(db, job_id, f"Compress cancelled — {completed} done, {failed} failed")
            return

        if failed > 0:
            job.error = f"{failed} of {total} file(s) failed"
        job.status = JobStatus.FAILED if (failed > 0 and completed == 0) else JobStatus.COMPLETED
        job.progress = 100.0
        job.finished_at = now()
        job.current_file = f"{completed}/{total} compressed"
        db.commit()
        log(db, job_id, f"Compress complete — {completed} succeeded, {failed} failed")

    except Exception as exc:
        fail_job(db, job, exc)
    finally:
        db.close()
