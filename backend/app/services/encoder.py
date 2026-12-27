import subprocess
import threading

_encoders: dict[str, str] | None = None

PRESETS: dict[str, int] = {
    "high": 18,
    "medium": 23,
    "low": 28,
}

# Codecs that are at least as efficient as H.264 — transcode these to HEVC
# to avoid size blowup. H.264 and older always target H.264.
_EFFICIENT_CODECS = {"hevc", "av1", "vp9"}

_H264_PRIORITY = ["h264_nvenc", "h264_qsv", "h264_amf", "h264_vaapi", "libx264"]
_HEVC_PRIORITY = ["hevc_nvenc", "hevc_qsv", "hevc_amf", "hevc_vaapi", "libx265"]
_AV1_PRIORITY = ["av1_nvenc", "av1_qsv", "av1_amf", "libsvtav1", "libaom-av1"]

_FAMILY_MAP: dict[str, str] = {
    "h264_nvenc": "nvenc",
    "hevc_nvenc": "nvenc",
    "av1_nvenc": "nvenc",
    "h264_qsv": "qsv",
    "hevc_qsv": "qsv",
    "av1_qsv": "qsv",
    "h264_amf": "amf",
    "hevc_amf": "amf",
    "av1_amf": "amf",
    "h264_vaapi": "vaapi",
    "hevc_vaapi": "vaapi",
}

# NVIDIA consumer cards cap at 3 simultaneous NVENC sessions on older drivers.
# QSV/AMF/VAAPI have no known hard session limit.
_CONCURRENT_HINT: dict[str, int | None] = {
    "nvenc": 3,
    "qsv": None,
    "amf": None,
    "vaapi": None,
    "software": None,
}


def hw_init_args(family: str, node: str) -> list[str]:
    """Global ffmpeg arguments that open the render node `node` for QSV or VAAPI encoding. QSV
    derives its device from a VAAPI one: ffmpeg ignores a path given to `qsv=` directly and uses
    the first Intel device."""
    if family == "qsv":
        return [
            "-init_hw_device",
            f"vaapi=va:{node}",
            "-init_hw_device",
            "qsv=qs@va",
            "-filter_hw_device",
            "qs",
        ]
    return ["-init_hw_device", f"vaapi=va:{node}", "-filter_hw_device", "va"]


def hw_upload_filter(family: str, ten_bit: bool = False, surfaces: bool = False) -> str:
    """The filter that moves CPU frames onto the QSV or VAAPI device: 8-bit (nv12), or 10-bit
    (p010) so a 10-bit source keeps its depth and the encoder picks the Main 10 profile.
    `surfaces` (VAAPI): the decoder may already hand over GPU frames, which pass through."""
    pix = "p010" if ten_bit else "nv12"
    if surfaces:
        pix += "|vaapi"
    return (
        f"format={pix},hwupload=extra_hw_frames=64" if family == "qsv" else f"format={pix},hwupload"
    )


_TEST_ENCODE_TIMEOUT = 15  # seconds; a hung driver must not stall the first Compress page load


def _test_encode(encoder: str, device: str | None) -> bool:
    """True if `encoder` can encode a tiny clip. Listing in `ffmpeg -encoders` only means it was
    compiled in, not that a driver and a device are there. QSV and VAAPI get the same device
    arguments a real job uses (`compressor._build_compress_cmd`); `device` is their render node."""
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=320x240:d=0.2:r=10",
    ]
    quality: list[str] = []
    if encoder.endswith("_qsv") or encoder.endswith("_vaapi"):
        if not device:
            return False
        family = _FAMILY_MAP[encoder]
        cmd += [*hw_init_args(family, device), "-vf", hw_upload_filter(family)]
        if family == "qsv":
            quality = ["-global_quality", "28", "-preset", "medium"]
        else:
            quality = ["-rc_mode", "CQP", "-qp", "29"]
    cmd += ["-frames:v", "2", "-c:v", encoder, *quality, "-f", "null", "-"]
    try:
        result = subprocess.run(cmd, capture_output=True, timeout=_TEST_ENCODE_TIMEOUT, check=False)
    except Exception:
        return False
    return result.returncode == 0


# Encoders `compressor._encoder_args` has no quality arguments for: they would encode at the
# driver's default bitrate whatever the quality setting says, so they are never picked.
_UNDRIVEN = {"h264_amf", "hevc_amf", "av1_amf", "av1_qsv"}


def _first_working(priority: list[str], listed: str) -> str:
    """The first listed hardware encoder whose test encode passes, else the first listed software
    encoder, else the first software entry of `priority`."""
    from app.services.gpu_pool import devices_for_family  # lazy: gpu_pool is a sibling service

    software = [e for e in priority if e.startswith("lib")]
    for name in priority:
        if name in software or name in _UNDRIVEN or name not in listed:
            continue
        device = None
        if name.endswith(("_qsv", "_vaapi")):
            devices = devices_for_family(_FAMILY_MAP[name])
            if not devices:
                continue
            device = devices[0].index
        if _test_encode(name, device):
            return name
    return next((e for e in software if e in listed), software[0])


def _probe() -> tuple[dict[str, str], bool]:
    """The best encoder per codec that actually runs, and whether a second look could change it:
    a driver that was not ready, or a card another process had busy, fails its test encode once
    and passes later. Hardware encoders (priority order) are chosen only if a tiny test encode
    succeeds."""
    try:
        result = subprocess.run(
            ["ffmpeg", "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        stdout = result.stdout
        priorities = {"h264": _H264_PRIORITY, "hevc": _HEVC_PRIORITY, "av1": _AV1_PRIORITY}
        picked = {codec: _first_working(prio, stdout) for codec, prio in priorities.items()}
        retry = any(
            picked[codec].startswith("lib")
            and any(n in stdout for n in prio if not n.startswith("lib") and n not in _UNDRIVEN)
            for codec, prio in priorities.items()
        )
        return picked, retry
    except Exception:
        return {"h264": "libx264", "hevc": "libx265", "av1": "libsvtav1"}, False


def _probe_encoders() -> dict[str, str]:
    return _probe()[0]


# Seconds after the first probe at which a software pick is checked again, then it is left alone.
_RETRY_DELAYS = (120, 600)
_probe_lock = threading.Lock()


def _schedule_reprobe(attempt: int) -> None:
    timer = threading.Timer(_RETRY_DELAYS[attempt], _reprobe, [attempt])
    timer.daemon = True
    timer.start()


def _reprobe(attempt: int) -> None:
    global _encoders
    picked, retry = _probe()
    # Only ever an upgrade: a card busy with a running job now must not undo a hardware pick.
    current = _get_encoders()
    _encoders = {
        codec: current[codec] if not current[codec].startswith("lib") else picked[codec]
        for codec in current
    }
    if retry and attempt + 1 < len(_RETRY_DELAYS):
        _schedule_reprobe(attempt + 1)


def _get_encoders() -> dict[str, str]:
    global _encoders
    if _encoders is None:
        with _probe_lock:
            if _encoders is None:
                picked, retry = _probe()
                _encoders = picked
                if retry:
                    _schedule_reprobe(0)
    return _encoders


def get_encoder_family() -> str:
    enc = _get_encoders()
    for name in enc.values():
        family = _FAMILY_MAP.get(name)
        if family:
            return family
    return "software"


def get_concurrent_limit_hint() -> int | None:
    """
    Return a suggested max for simultaneous encode sessions, or None if unknown.
    NVIDIA consumer GPUs are typically limited to 3 on older drivers.
    """
    return _CONCURRENT_HINT.get(get_encoder_family())


def detect_encoder() -> str:
    return _get_encoders()["h264"]


def codec_for_source(source_codec: str | None) -> str:
    """The output codec a source is compressed to: HEVC for a source at least as
    efficient as H.264, H.264 otherwise."""
    if source_codec and source_codec.lower() in _EFFICIENT_CODECS:
        return "hevc"
    return "h264"


def encoder_for_codec(source_codec: str | None) -> str:
    return _get_encoders()[codec_for_source(source_codec)]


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


def family_for_codec_target() -> dict[str, str]:
    return {codec: family_for_encoder(name) for codec, name in _get_encoders().items()}


def family_for_encoder(encoder_name: str) -> str:
    """Return the family ('nvenc' | 'qsv' | 'amf' | 'vaapi' | 'software') for a
    specific encoder name — unlike get_encoder_family(), which reports the
    globally-cached family, this takes any encoder string directly (e.g. the
    one actually resolved for one job's codec)."""
    return _FAMILY_MAP.get(encoder_name, "software")
