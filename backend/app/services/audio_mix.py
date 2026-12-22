"""Audio track rules shared by the track engine and Compress."""

from collections.abc import Sequence

LOSSLESS_AUDIO = frozenset({"flac", "alac", "truehd", "mlp", "wavpack", "tta"})
_LAYOUTS = {1: "mono", 2: "stereo", 3: "3.0", 4: "quad", 5: "5.0", 6: "5.1", 7: "6.1", 8: "7.1"}


def mix_filter(inputs: Sequence[tuple[str, int]], out_label: str) -> str:
    """The filtergraph summing `inputs`, as (input specifier, channels), into `[out_label]`.

    The output takes the first input's sample rate."""
    widest = max(channels for _, channels in inputs) or 2
    layout = _LAYOUTS.get(widest, f"{widest}c")
    # amix ignores timestamps, so aresample first pads each track out to the file's own start.
    chains = [
        f"[{spec}]aresample=async=1:first_pts=0,aformat=channel_layouts={layout}[m{n}]"
        for n, (spec, _) in enumerate(inputs)
    ]
    labels = "".join(f"[m{n}]" for n in range(len(inputs)))
    mix = (
        f"{labels}amix=inputs={len(inputs)}:normalize=0:duration=longest,"
        f"alimiter=limit=1:level=disabled:latency=true[{out_label}]"
    )
    return ";".join([*chains, mix])


def master_codec_args(
    sources: Sequence[tuple[str, int]], ext: str, spec: str, kbps: int | None = None
) -> list[str]:
    """Encoder arguments for the combined track, output audio stream `spec` of an `ext` file.

    `sources` are the mixed tracks as (codec, channels); `kbps` overrides the lossy bitrate."""
    lossless = all(c in LOSSLESS_AUDIO or c.startswith("pcm_") for c, _ in sources)
    if ext == ".mkv" and lossless:
        return [f"-c:a:{spec}", "flac"]
    if ext == ".webm":
        codec, rate = "libopus", 192
    else:
        codec, rate = "aac", 384 if max(channels for _, channels in sources) > 2 else 192
    return [f"-c:a:{spec}", codec, f"-b:a:{spec}", f"{kbps or rate}k"]


def normalize_language(tag: str | None) -> str:
    """A track's language tag in lower case; "" when it has none (`und` means none)."""
    code = (tag or "").strip().lower()
    return "" if code == "und" else code


def track_title(tags: dict | None) -> str | None:
    """A track's title from its stream tags. MP4 and MOV hand it back as `name`."""
    lowered = {str(k).lower(): v for k, v in (tags or {}).items()}
    return lowered.get("title") or lowered.get("name")


def normalize_title(title: str | None) -> str:
    return (title or "").strip()
