"""Fake ffprobe output for tests that need the scanners' real field-mapping code
(`probe_metadata`, `probe_audio_metadata`) without running ffprobe."""


def video_probe(
    *,
    duration: float = 10.0,
    size: int = 1000,
    codec: str = "h264",
    width: int = 1280,
    height: int = 720,
    fps: str = "30/1",
    bit_rate: int | None = 800_000,
    creation_time: str | None = None,
    format_name: str | None = None,
    extra_streams: list[dict] | None = None,
    tags: dict[str, str] | None = None,
    stream_tags: dict[str, str] | None = None,
) -> dict:
    """What `ffprobe -show_entries stream=...,format=... -of json` prints for one video.

    `extra_streams` are appended after the video stream (see `audio_stream`, `subtitle_stream`).
    `tags` are extra container tags (keep ffprobe's own key case, e.g. Matroska's `DATE`);
    `stream_tags` are tags on the video stream."""
    stream = {
        "index": 0,
        "codec_name": codec,
        "codec_type": "video",
        "width": width,
        "height": height,
        "r_frame_rate": fps,
    }
    if bit_rate is not None:
        stream["bit_rate"] = str(bit_rate)
    if stream_tags:
        stream["tags"] = dict(stream_tags)
    fmt: dict = {"duration": str(duration), "size": str(size)}
    if creation_time or tags:
        fmt["tags"] = {
            **({"creation_time": creation_time} if creation_time else {}),
            **(tags or {}),
        }
    if format_name:
        fmt["format_name"] = format_name
    return {"streams": [stream, *(extra_streams or [])], "format": fmt}


def audio_stream(
    index: int,
    codec: str = "aac",
    *,
    channels: int = 2,
    language: str | None = None,
    bit_rate: int | None = None,
    bps_tag: int | None = None,
    default: bool = False,
) -> dict:
    """One audio stream of a video's probe."""
    stream: dict = {
        "index": index,
        "codec_type": "audio",
        "codec_name": codec,
        "sample_rate": "48000",
        "channels": channels,
        "channel_layout": "5.1" if channels == 6 else "stereo",
        "disposition": {"default": int(default)},
    }
    if bit_rate is not None:
        stream["bit_rate"] = str(bit_rate)
    tags = {}
    if language:
        tags["language"] = language
    if bps_tag is not None:
        tags["BPS"] = str(bps_tag)
    if tags:
        stream["tags"] = tags
    return stream


def subtitle_stream(
    index: int, codec: str = "subrip", *, language: str | None = None, forced: bool = False
) -> dict:
    stream: dict = {
        "index": index,
        "codec_type": "subtitle",
        "codec_name": codec,
        "disposition": {"default": 0, "forced": int(forced)},
    }
    if language:
        stream["tags"] = {"language": language}
    return stream


def audio_probe(
    *,
    duration: float = 180.0,
    size: int = 1000,
    codec: str = "mp3",
    sample_rate: int = 44100,
    channels: int = 2,
    bit_rate: int | None = 192_000,
    tags: dict[str, str] | None = None,
    stream_tags: dict[str, str] | None = None,
) -> dict:
    stream = {
        "codec_name": codec,
        "sample_rate": str(sample_rate),
        "channels": channels,
        "channel_layout": "stereo" if channels == 2 else "mono",
    }
    if bit_rate is not None:
        stream["bit_rate"] = str(bit_rate)
    if stream_tags:
        stream["tags"] = dict(stream_tags)
    fmt: dict = {"duration": str(duration), "size": str(size)}
    if tags:
        fmt["tags"] = dict(tags)
    return {"streams": [stream], "format": fmt}
