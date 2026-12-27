"""Audio track rules shared by the track engine and Compress."""

import re
from collections.abc import Sequence
from typing import NamedTuple

from app.services.audio_repair import REPAIR_FILTER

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
# The speakers of each layout up to eight channels, as `ffmpeg -layouts` lists them.
SPEAKERS = {
    "mono": "FC",
    "stereo": "FL+FR",
    "2.1": "FL+FR+LFE",
    "3.0": "FL+FR+FC",
    "3.0(back)": "FL+FR+BC",
    "4.0": "FL+FR+FC+BC",
    "quad": "FL+FR+BL+BR",
    "3.1": "FL+FR+FC+LFE",
    "5.0": "FL+FR+FC+BL+BR",
    "4.1": "FL+FR+FC+LFE+BC",
    "5.1": "FL+FR+FC+LFE+BL+BR",
    "6.0": "FL+FR+FC+BC+SL+SR",
    "6.0(front)": "FL+FR+FLC+FRC+SL+SR",
    "3.1.2": "FL+FR+FC+LFE+TFL+TFR",
    "hexagonal": "FL+FR+FC+BL+BR+BC",
    "6.1": "FL+FR+FC+LFE+BC+SL+SR",
    "6.1(back)": "FL+FR+FC+LFE+BL+BR+BC",
    "6.1(front)": "FL+FR+LFE+FLC+FRC+SL+SR",
    "7.0": "FL+FR+FC+BL+BR+SL+SR",
    "7.0(front)": "FL+FR+FC+FLC+FRC+SL+SR",
    "7.1": "FL+FR+FC+LFE+BL+BR+SL+SR",
    "7.1(wide)": "FL+FR+FC+LFE+BL+BR+FLC+FRC",
    "7.1(wide-side)": "FL+FR+FC+LFE+FLC+FRC+SL+SR",
    "5.1.2": "FL+FR+FC+LFE+SL+SR+TFL+TFR",
    "5.1.2(back)": "FL+FR+FC+LFE+BL+BR+TFL+TFR",
    "octagonal": "FL+FR+FC+BL+BR+BC+SL+SR",
    "cube": "FL+FR+BL+BR+TFL+TFR+TBL+TBR",
}
_SIDE_NAMES = {"BL": "SL", "BR": "SR"}
# ISO 639-2 has a second, /T code for these; `sve` is how QuickTime writes Swedish.
_B_CODES = {
    "sqi": "alb", "hye": "arm", "eus": "baq", "mya": "bur", "zho": "chi", "ces": "cze",
    "nld": "dut", "fra": "fre", "kat": "geo", "deu": "ger", "ell": "gre", "isl": "ice",
    "mkd": "mac", "mri": "mao", "msa": "may", "fas": "per", "ron": "rum", "slk": "slo",
    "bod": "tib", "cym": "wel", "sve": "swe",
}  # fmt: skip
# The MOV muxer silently drops a code outside QuickTime's list, which has these forms instead.
_MOV_CODES = {"cze": "ces", "fre": "fra", "rum": "ron", "slo": "slk", "swe": "sve"}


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


def _speakers(layout: str) -> list[str]:
    return SPEAKERS.get(layout, layout).split("+")


def _places(layout: str) -> set[str]:
    """`layout`'s speakers for comparing: a lone surround pair is one, named side or back."""
    names = set(_speakers(layout))
    if "SL" in names and "BL" not in names:
        return names - {"SL", "SR"} | {"BL", "BR"}
    return names


def _widest(inputs: Sequence[MixInput]) -> str:
    """The layout the tracks are summed in: the widest one's, or when that lacks a speaker another
    has, one that holds them all, because the resampler folds or drops such a speaker."""
    found = [(i.channels or 2, channel_layout(i.layout, i.channels)) for i in inputs]
    # A mono track has no place of its own: it is heard through whatever the front is.
    needed = set().union(*(_places(layout) for _, layout in found if layout != "mono"))
    widest_first = [layout for _, layout in sorted(found, key=lambda f: -f[0])]
    for layout in [*widest_first, "5.1", "6.1", "7.1"]:
        if needed <= _places(layout):
            return layout
    # Nothing holds a rear centre beside two surround pairs, so 7.1 splits it between the rears.
    if needed - {"BC"} <= _places("7.1"):
        return "7.1"
    raise ValueError("These speaker layouts cannot be combined without losing a speaker")


def _side_rears(source: str, layout: str) -> str:
    """A filter renaming `source`'s rear pair to the side pair `layout` has instead, or "".
    Left as back speakers they would be folded into a rear centre."""
    have, want = _speakers(source), _speakers(layout)
    if "BL" not in have or "SL" in have or "SL" not in want or "BL" in want:
        return ""
    routes = "|".join(f"{c}-{_SIDE_NAMES.get(c, c)}" for c in have)
    # Not `pan`: it silences a channel when the new names change the speakers' order.
    return f"aformat=channel_layouts={source},channelmap=map={routes},"


def mix_layout(inputs: Sequence[MixInput], codec: str | None = None) -> str:
    """The layout of the combined track, encoded as `codec`. Raises ValueError when no layout
    holds every speaker."""
    layout = _widest(inputs)
    return "5.1" if codec == "aac" and layout in _AAC_AS_5_1 else layout


def mix_filter(
    inputs: Sequence[MixInput],
    out_label: str,
    codec: str,
    *,
    stereo: bool = False,
    repair_to: float | None = None,
) -> str:
    """The filtergraph summing `inputs` into `[out_label]`, to be encoded as `codec`, and with
    `stereo` folded to two channels. `repair_to` makes unreadable parts silent, up to that many
    seconds from the start.

    The output takes the first input's sample rate. Give each track an `-i` of its own, or the
    mix holds the whole file in memory when one track ends long before the others."""
    layout = _widest(inputs)
    # amix ignores timestamps, so aresample first pads each track out to the file's own start.
    fill = "aresample=async=1:first_pts=0" if repair_to is None else REPAIR_FILTER
    chains = []
    for n, track in enumerate(inputs):
        rears = _side_rears(channel_layout(track.layout, track.channels), layout)
        pad = f"[{track.spec}]{fill}"
        chains.append(f"{pad},{rears}aformat=channel_layouts={layout}[m{n}]")
    labels = "".join(f"[m{n}]" for n in range(len(inputs)))
    # Folded before the limiter, or the downmix can still clip.
    fold = "aformat=channel_layouts=stereo," if stereo else ""
    mix = (
        f"{labels}amix=inputs={len(inputs)}:normalize=0:duration=longest,{fold}"
        "alimiter=limit=1:level=disabled:latency=true"
    )
    if not stereo and mix_layout(inputs, codec) != layout:
        mix += f",pan=5.1|FL=FL|FR=FR|FC=FC|LFE=LFE{_AAC_AS_5_1[layout]}"
    if repair_to is not None:
        mix += f",apad=whole_dur={repair_to}"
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
    """A track's language as one code, the ISO 639-2 /B one in lower case; "" when it has none
    (`und` means none)."""
    code = (tag or "").strip().lower()
    return "" if code == "und" else _B_CODES.get(code, code)


def written_language(code: str, ext: str) -> str:
    """The tag to give ffmpeg for a `normalize_language` code in an `ext` file."""
    return _MOV_CODES.get(code, code) if ext == ".mov" else code


def same_language(tags: Sequence[str | None]) -> bool:
    """Whether tracks carrying these language tags can be combined: two or more, all in one
    language (all untagged counts as one)."""
    return len(tags) > 1 and len({normalize_language(tag) for tag in tags}) == 1


def with_normalized_languages(details: dict | None) -> dict | None:
    """A file's details with each audio track's language as `normalize_language` reads it."""
    if not details or details.get("audio_tracks") is None:
        return details
    tracks = [
        {**t, "language": normalize_language(t["language"]) or None}
        for t in details["audio_tracks"]
    ]
    return {**details, "audio_tracks": tracks}


def track_title(tags: dict | None) -> str | None:
    """A track's title from its stream tags. MP4 and MOV hand it back as `name`."""
    lowered = {str(k).lower(): v for k, v in (tags or {}).items()}
    return lowered.get("title") or lowered.get("name")


def normalize_title(title: str | None) -> str:
    return (title or "").strip()
