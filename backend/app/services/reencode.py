"""The re-encode choices Toolbox and a trimmed download share."""

import re
import shlex

from app.services.compressor import _encoder_args
from app.services.encoder import codec_for_source
from app.services.retry_cpu import software_encoder

# Near-lossless, so a cut costs as little quality as a re-encode can.
TRIM_CRF = 18
# Deeper-than-8-bit profiles as a codec string spells them: AV1, VP9, HEVC, H.264.
_DEEP_CODEC = re.compile(r"av01\.\d\.\d+[MH]\.1[02]|vp0?9\.0[23]|h(ev|vc)1\.2|avc1\.6E", re.I)


def codec_like(source_codec: str | None, ten_bit: bool) -> str | None:
    """The source codec to choose an encoder for. No GPU writes 10-bit H.264, so a deeper
    picture is encoded as a HEVC source would be."""
    return "hevc" if ten_bit else source_codec


def is_deep(vcodec: str | None, dynamic_range: str | None) -> bool:
    """Whether a download's chosen video is 10-bit or HDR."""
    return (dynamic_range or "SDR") != "SDR" or bool(_DEEP_CODEC.search(vcodec or ""))


def download_trim_args(options: dict) -> list[str]:
    """yt-dlp options for the trim of a download, or none. A video is re-encoded so both ends
    land where asked: a copied cut can only start on a keyframe."""
    start, end = options.get("trim_start"), options.get("trim_end")
    if not (start or end):
        return []
    args = ["--download-sections", f"*{start or '0'}-{end or 'inf'}"]
    if options.get("audio_only"):
        return args
    ten_bit = bool(options.get("_ten_bit"))
    codec = codec_for_source(codec_like(None, ten_bit))
    # The CPU encoder: a section is short, and yt-dlp's ffmpeg run cannot retry a failed GPU.
    encode = _encoder_args(software_encoder(codec), codec, TRIM_CRF, "medium", None)
    encode += ["-tag:v", "hvc1"] if codec == "hevc" else ["-pix_fmt", "yuv420p"]
    encode += ["-c:a", "aac", "-b:a", "192k"]
    return [
        *args,
        "--force-keyframes-at-cuts",
        "--merge-output-format",
        "mp4",
        # A single-file source (a plain .webm) keeps its own name, which cannot hold H.264.
        "--parse-metadata",
        "video:mp4:(?P<ext>.+)",
        "--downloader-args",
        f"ffmpeg_o:{shlex.join(encode)}",
    ]
