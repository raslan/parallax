"""Audio track rules shared by the track engine and Compress."""

import re
from collections.abc import Sequence
from typing import NamedTuple

LOSSLESS_AUDIO = frozenset({"flac", "alac", "truehd", "mlp", "wavpack", "tta", "dts_hd_ma"})
# What ffmpeg takes a track that names no layout to be, so converting from it loses no channel.
_DEFAULT_LAYOUTS = {
    1: "mono", 2: "stereo", 3: "2.1", 4: "4.0", 5: "5.0", 6: "5.1", 7: "6.1", 8: "7.1"
}  # fmt: skip
# The same samples under a name AAC can write: it stores these with no layout at all.
_SAME_AS = {"5.1(side)": "5.1", "5.0(side)": "5.0", "quad(side)": "quad", "downmix": "stereo"}
# AAC writes these with no layout either, and a player then reads the LFE as another speaker, so
# they go into 5.1: what 4.1's rear centre adds to each rear speaker.
_AAC_AS_5_1 = {"3.1": "", "4.1": "|BL=0.707*BC|BR=0.707*BC"}


class MixInput(NamedTuple):
    """One track to mix: its ffmpeg input specifier and what ffprobe says about it."""

    spec: str
    channels: int
    layout: str | None = None


def codec_id(codec: str, profile: str | None) -> str:
    """`codec`, with DTS-HD Master Audio told apart from the lossy kinds of DTS."""
    if codec == "dts" and (profile or "").startswith("DTS-HD MA"):
        return "dts_hd_ma"
    return codec


def channel_layout(layout: str | None, channels: int) -> str:
    """A probed track's layout as the filters take it."""
    if layout and (custom := re.fullmatch(r"\d+ channels \((.+)\)", layout)):
        return custom[1]
    if not layout or layout == "unknown" or layout.endswith("channels"):
        return _DEFAULT_LAYOUTS.get(channels or 2, f"{channels}c")
    return _SAME_AS.get(layout, layout)


def has_lfe(layout: str) -> bool:
    return "LFE" in layout.split("+") or bool(re.match(r"\d+\.[1-9]", layout))


def _widest(inputs: Sequence[MixInput]) -> str:
    """The layout the tracks are summed in: the widest one's, widened when that has no LFE and
    another's does, because the resampler drops an LFE the output has no place for."""
    found = [(i.channels or 2, channel_layout(i.layout, i.channels)) for i in inputs]
    channels, layout = max(found, key=lambda f: (f[0], has_lfe(f[1])))
    if has_lfe(layout) or not any(has_lfe(other) for _, other in found):
        return layout
    if channels <= 5:
        return "5.1"
    return "6.1" if channels == 6 else "7.1"


def mix_layout(inputs: Sequence[MixInput], codec: str) -> str:
    """The layout of the combined track, encoded as `codec`."""
    layout = _widest(inputs)
    return "5.1" if codec == "aac" and layout in _AAC_AS_5_1 else layout


def mix_filter(inputs: Sequence[MixInput], out_label: str, codec: str) -> str:
    """The filtergraph summing `inputs` into `[out_label]`, to be encoded as `codec`.

    The output takes the first input's sample rate. Give each track an `-i` of its own, or the
    mix holds the whole file in memory when one track ends long before the others."""
    layout = _widest(inputs)
    # amix ignores timestamps, so aresample first pads each track out to the file's own start.
    chains = [
        f"[{track.spec}]aresample=async=1:first_pts=0,aformat=channel_layouts={layout}[m{n}]"
        for n, track in enumerate(inputs)
    ]
    labels = "".join(f"[m{n}]" for n in range(len(inputs)))
    mix = (
        f"{labels}amix=inputs={len(inputs)}:normalize=0:duration=longest,"
        "alimiter=limit=1:level=disabled:latency=true"
    )
    if mix_layout(inputs, codec) != layout:
        mix += f",pan=5.1|FL=FL|FR=FR|FC=FC|LFE=LFE{_AAC_AS_5_1[layout]}"
    return ";".join([*chains, f"{mix}[{out_label}]"])


def master_codec(sources: Sequence[tuple[str, int]], ext: str) -> str:
    """The encoder of the combined track of an `ext` file; `sources` as (codec, channels)."""
    if ext == ".webm":
        return "libopus"
    lossless = all(c in LOSSLESS_AUDIO or c.startswith("pcm_") for c, _ in sources)
    return "flac" if ext == ".mkv" and lossless else "aac"


def master_codec_args(
    sources: Sequence[tuple[str, int]], ext: str, spec: str, kbps: int | None = None
) -> list[str]:
    """Encoder arguments for the combined track, output audio stream `spec` of an `ext` file.

    `sources` are the mixed tracks as (codec, channels); `kbps` overrides the lossy bitrate."""
    codec = master_codec(sources, ext)
    if codec == "flac":
        return [f"-c:a:{spec}", codec]
    surround = codec == "aac" and max(channels for _, channels in sources) > 2
    return [f"-c:a:{spec}", codec, f"-b:a:{spec}", f"{kbps or (384 if surround else 192)}k"]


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
