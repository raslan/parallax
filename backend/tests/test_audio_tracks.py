import ctypes
import ctypes.util
import glob
import hashlib
import json
import os
import struct
import subprocess
from dataclasses import replace

import numpy as np
import pytest
from mutagen.mp4 import MP4, MP4FreeForm

from app.services import audio_combine, audio_mix, audio_tracks, media_length, mp4_boxes
from app.services.audio_mix import (
    MixInput,
    codec_id,
    master_codec_args,
    mix_filter,
    mix_layout,
    normalize_language,
    track_title,
)
from app.services.audio_tracks import (
    Track,
    TrackChange,
    TrackChangeError,
    TracksChanged,
    apply_change,
    probe_tracks,
    validate_change,
)
from app.services.common import clear_cancel, request_cancel
from tests.ffmpeg_memory import (
    LONG,
    SHORT,
    assert_length_costs_no_memory,
    peak_memory,
    reporting_memory,
    uneven_tracks,
)
from tests.test_video_data_tracks import _camera_file, _data_tags

_JOB = 4815
_JPN_ENG = (("jpn", None), ("eng", None))
_UNTAGGED_ENG = (("", None), ("eng", None))
_COMMENTARY = (("", None), ("eng", "Commentary"))


def _ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *map(str, args)], check=True)


def _probe(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-show_chapters", "-show_format"]
        + ["-count_packets", "-of", "json", str(path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return json.loads(out)


def _tags(stream):
    return {k.lower(): v for k, v in (stream.get("tags") or {}).items()}


def _format_tags(path):
    return {k.lower(): v for k, v in _probe(path)["format"].get("tags", {}).items()}


def _audio(path):
    return [s for s in _probe(path)["streams"] if s["codec_type"] == "audio"]


def _codecs(path):
    return [s["codec_name"] for s in _audio(path)]


def _languages(path):
    return [_tags(s).get("language") for s in _audio(path)]


def _defaults(path):
    return [s["disposition"]["default"] for s in _audio(path)]


def _others(path):
    """Everything that is not audio: kind, codec, packet count, flags and the naming tags."""
    keep = ("language", "title", "name", "filename", "mimetype")
    return sorted(
        (
            s["codec_type"],
            s["codec_name"],
            s.get("nb_read_packets"),
            tuple(sorted(k for k, v in s["disposition"].items() if v)),
            tuple(sorted((k, v) for k, v in _tags(s).items() if k in keep)),
        )
        for s in _probe(path)["streams"]
        if s["codec_type"] != "audio"
    )


def _chapters(path):
    return [(c["start_time"], c["end_time"], c["tags"]["title"]) for c in _probe(path)["chapters"]]


def _digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _apply(path, change, *, job_id=None, progress=lambda f: None):
    notes = []
    apply_change(
        str(path),
        change,
        job_id=job_id,
        progress=progress,
        note=lambda level, message: notes.append((level, message)),
    )
    return notes


def _inputs(folder, seconds=4):
    srt = folder / "s.srt"
    srt.write_text("1\n00:00:01,000 --> 00:00:02,000\nhi\n")
    meta = folder / "chapters.txt"
    meta.write_text(
        ";FFMETADATA1\ntitle=Source title\n"
        "[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=2000\ntitle=One\n"
        "[CHAPTER]\nTIMEBASE=1/1000\nSTART=2000\nEND=4000\ntitle=Two\n"
    )
    return [
        "-f", "lavfi", "-i", f"testsrc=d={seconds}:s=160x120:r=10",
        "-f", "lavfi", "-i", f"sine=f=440:d={seconds}",
        "-f", "lavfi", "-i", f"sine=f=880:d={seconds}",
        "-i", srt, "-i", meta,
        "-map", "0:v", "-map", "1:a", "-map", "2:a", "-map", "3:s",
        "-map_metadata", "4", "-map_chapters", "4",
    ]  # fmt: skip


@pytest.fixture
def clip(tmp_path):
    """MKV with video, a jpn AAC track, a default+forced eng Opus track, a subtitle, chapters,
    a font and a cover."""
    plain = tmp_path / "plain.mkv"
    _ffmpeg(
        *_inputs(tmp_path),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a:0", "aac", "-c:a:1", "libopus",
        "-c:s", "srt",
        "-metadata:s:a:0", "language=jpn", "-metadata:s:a:1", "language=eng",
        "-disposition:a:0", "0", "-disposition:a:1", "default+forced",
        plain,
    )  # fmt: skip
    cover = tmp_path / "cover.jpg"
    _ffmpeg("-f", "lavfi", "-i", "color=red:s=64x48", "-frames:v", "1", cover)
    font = tmp_path / "f.ttf"
    font.write_bytes(b"not really a font")
    folder = tmp_path / "media"
    folder.mkdir()
    path = folder / "clip.mkv"
    _ffmpeg(
        "-i", plain, "-map", "0", "-c", "copy",
        "-disposition:a:0", "0", "-disposition:a:1", "default+forced",
        "-attach", font, "-metadata:s:t:0", "mimetype=application/x-truetype-font",
        "-attach", cover, "-metadata:s:t:1", "mimetype=image/jpeg",
        "-metadata:s:t:1", "filename=cover.jpg",
        path,
    )  # fmt: skip
    return path


def _simple(folder, ext, *extra):
    """Video plus an untagged first track (the default one) and an eng second track."""
    webm = ext == "webm"
    path = folder / f"simple.{ext}"
    sub = {"mkv": "srt", "webm": "webvtt"}.get(ext, "mov_text")
    _ffmpeg(
        *_inputs(folder),
        "-c:v", "libvpx" if webm else "libx264", "-pix_fmt", "yuv420p",
        "-c:a", "libopus" if webm else "aac", "-c:s", sub,
        "-metadata:s:a:1", "language=eng",
        "-disposition:a:0", "default", "-disposition:a:1", "0",
        *extra,
        path,
    )  # fmt: skip
    return path


@pytest.mark.media
def test_probe_tracks_reads_each_audio_track(clip):
    first, second = probe_tracks(str(clip))

    assert (first.ordinal, first.codec, first.language, first.default) == (0, "aac", "jpn", False)
    assert (second.ordinal, second.codec, second.language, second.default) == (
        1,
        "opus",
        "eng",
        True,
    )
    assert first.channels == 1 and first.sample_rate == 44100 and first.title is None
    assert second.index == first.index + 1


@pytest.mark.media
def test_setting_default_moves_that_track_first_and_keeps_other_flags(clip):
    before, chapters = _others(clip), _chapters(clip)

    _apply(clip, TrackChange(expect=_JPN_ENG, default=1))

    a = _audio(clip)
    assert [s["tags"]["language"] for s in a] == ["eng", "jpn"]
    assert a[0]["disposition"]["default"] == 1 and a[0]["disposition"]["forced"] == 1
    assert a[1]["disposition"]["default"] == 0
    assert _codecs(clip) == ["opus", "aac"]
    assert _others(clip) == before and _chapters(clip) == chapters
    order = [s["codec_type"] for s in _probe(clip)["streams"]]
    assert order.index("subtitle") > max(i for i, k in enumerate(order) if k == "audio")


@pytest.mark.media
def test_remove_keeps_every_other_stream(clip):
    before, chapters = _others(clip), _chapters(clip)

    _apply(clip, TrackChange(expect=_JPN_ENG, remove=frozenset({1})))

    assert _others(clip) == before and _chapters(clip) == chapters
    assert _codecs(clip) == ["aac"]
    assert _probe(clip)["format"]["tags"]["title"] == "Source title"


@pytest.mark.media
def test_removing_the_default_makes_the_first_remaining_default(clip):
    _apply(clip, TrackChange(expect=_JPN_ENG, remove=frozenset({1})))

    assert _languages(clip) == ["jpn"]
    assert _defaults(clip) == [1]


@pytest.mark.media
def test_set_language_writes_the_tag_without_reencoding(clip):
    before = [(s["codec_name"], s["nb_read_packets"]) for s in _audio(clip)]

    _apply(clip, TrackChange(expect=_JPN_ENG, languages={0: "kor"}))

    assert _languages(clip) == ["kor", "eng"]
    assert [(s["codec_name"], s["nb_read_packets"]) for s in _audio(clip)] == before
    assert _defaults(clip) == [0, 1]


@pytest.mark.media
def test_a_language_change_does_not_hand_out_a_default(tmp_path):
    path = _simple(tmp_path, "mkv", "-disposition:a:0", "0")
    assert _defaults(path) == [0, 0]

    _apply(path, TrackChange(expect=_UNTAGGED_ENG, languages={0: "jpn"}))

    assert _defaults(path) == [0, 0]
    assert [s["disposition"]["default"] for s in _probe(path)["streams"]] == [0, 0, 0, 0]


@pytest.mark.media
@pytest.mark.parametrize("ext", ["mkv", "mp4", "mov", "m4v", "webm"])
def test_an_untagged_track_still_reads_as_untagged_after_a_change(tmp_path, ext):
    path = _simple(tmp_path, ext)
    before, chapters = _others(path), _chapters(path)

    notes = _apply(path, TrackChange(expect=_UNTAGGED_ENG, default=1))

    assert [t.language for t in probe_tracks(str(path))] == ["eng", ""]
    assert [t.default for t in probe_tracks(str(path))] == [True, False]
    assert _others(path) == before and _chapters(path) == chapters
    assert notes == []


@pytest.mark.media
@pytest.mark.parametrize("ext", ["mp4", "mov", "m4v"])
def test_mp4_family_keeps_track_titles_and_the_file_type(tmp_path, ext):
    titles = ["-metadata:s:a:1", "title=Commentary", "-metadata:s:s:0", "title=Signs"]
    source = _simple(tmp_path, "mov" if ext == "mov" else "mp4", *titles)
    path = tmp_path / f"titled.{ext}"
    source.rename(path)
    assert [t.title for t in probe_tracks(str(path))] == [None, "Commentary"]
    before = _others(path)

    _apply(path, TrackChange(expect=_COMMENTARY, default=1))

    assert [t.title for t in probe_tracks(str(path))] == ["Commentary", None]
    assert _others(path) == before
    assert any(("name", "Signs") in tags for *_, tags in before)


@pytest.mark.media
def test_mp4_keeps_its_attached_cover(tmp_path):
    plain = _simple(tmp_path, "mp4")
    cover = tmp_path / "c.jpg"
    _ffmpeg("-f", "lavfi", "-i", "color=red:s=64x48", "-frames:v", "1", cover)
    path = tmp_path / "covered.mp4"
    _ffmpeg(
        "-i", plain, "-i", cover, "-map", "0:v", "-map", "0:a", "-map", "0:s", "-map", "1",
        "-c", "copy", "-disposition:v:1", "attached_pic", path,
    )  # fmt: skip
    before = _others(path)

    _apply(path, TrackChange(expect=_UNTAGGED_ENG, remove=frozenset({0})))

    assert _others(path) == before
    assert _languages(path) == ["eng"]


def test_untagged_and_und_normalize_to_empty():
    assert normalize_language("und") == normalize_language(None) == ""
    assert normalize_language("ENG") == "eng"


_T_TO_B = (
    "sqi:alb hye:arm eus:baq mya:bur zho:chi ces:cze nld:dut fra:fre kat:geo deu:ger ell:gre "
    "isl:ice mkd:mac mri:mao msa:may fas:per ron:rum slk:slo bod:tib cym:wel sve:swe"
)


@pytest.mark.parametrize("pair", _T_TO_B.split())
def test_a_language_reads_as_one_code_whichever_the_file_uses(pair):
    other, code = pair.split(":")
    assert normalize_language(other.upper()) == normalize_language(code) == code


def _raw_languages(path):
    return [_tags(s).get("language") for s in _audio(path)]


@pytest.mark.media
@pytest.mark.parametrize(
    ("ext", "code", "written"),
    [
        ("mkv", "deu", "ger"),
        ("mkv", "fre", "fre"),
        ("mp4", "swe", "swe"),
        # QuickTime has its own list: these are the forms it can store.
        ("mov", "fre", "fra"),
        ("mov", "cze", "ces"),
        ("mov", "rum", "ron"),
        ("mov", "slo", "slk"),
        ("mov", "swe", "sve"),
        ("mov", "deu", "ger"),
        ("mov", "zho", "chi"),
        ("mov", "nld", "dut"),
    ],
)
def test_a_chosen_language_is_written_as_the_container_stores_it(tmp_path, ext, code, written):
    path = _simple(tmp_path, ext)

    _apply(path, TrackChange(expect=_UNTAGGED_ENG, languages={0: code}))

    assert _raw_languages(path)[0] == written
    assert probe_tracks(str(path))[0].language == normalize_language(code)


@pytest.mark.media
@pytest.mark.parametrize(("ext", "tag"), [("mkv", "deu"), ("mov", "fra")])
def test_a_file_tagged_with_the_other_code_can_be_changed(tmp_path, ext, tag):
    path = _simple(tmp_path, ext, "-metadata:s:a:1", f"language={tag}")
    code = normalize_language(tag)
    assert code != tag
    expect = (("", None), (code, None))

    _apply(path, TrackChange(expect=expect, default=1))

    # A tag nobody chose stays as the file had it.
    assert _raw_languages(path)[0] == tag
    assert [t.language for t in probe_tracks(str(path))] == [code, ""]


@pytest.mark.media
def test_combining_french_mov_tracks_keeps_the_language(tmp_path):
    path = _simple(tmp_path, "mov", "-metadata:s:a:0", "language=fra")
    _apply(path, TrackChange(expect=(("fre", None), ("eng", None)), languages={1: "fre"}))
    assert _raw_languages(path) == ["fra", "fra"]

    _apply(path, TrackChange(expect=(("fre", None), ("fre", None)), combine=(0, 1)))

    assert _raw_languages(path) == ["fra"]
    assert [t.language for t in probe_tracks(str(path))] == ["fre"]


def _track(ordinal, language, default=False):
    return Track(ordinal, ordinal + 1, "aac", 2, 48000, language, None, default)


@pytest.fixture
def tracks():
    return [_track(0, "jpn", default=True), _track(1, "eng")]


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (TrackChange(expect=(("eng", None), ("jpn", None))), "tracks changed"),
        (TrackChange(expect=(("jpn", None),)), "tracks changed"),
        (TrackChange(expect=(("jpn", "Commentary"), ("eng", None)), default=1), "tracks changed"),
        (TrackChange(expect=_JPN_ENG, remove=frozenset({0, 1})), "at least one"),
        (TrackChange(expect=_JPN_ENG, remove=frozenset({5})), "no track"),
        (TrackChange(expect=_JPN_ENG, default=2), "no track"),
        (TrackChange(expect=_JPN_ENG, languages={-1: "kor"}), "no track"),
        (TrackChange(expect=_JPN_ENG, remove=frozenset({0}), default=0), "removed"),
        (TrackChange(expect=_JPN_ENG, languages={0: "english"}), "language code"),
        (TrackChange(expect=_JPN_ENG, combine=(0,)), "two or more"),
        (TrackChange(expect=_JPN_ENG, combine=(1, 1)), "two or more"),
        (TrackChange(expect=_JPN_ENG, combine=(0, 1), remove=frozenset({1})), "removed and"),
        (TrackChange(expect=_JPN_ENG, combine=(0, 2)), "no track"),
        (TrackChange(expect=_JPN_ENG, default="master"), "no combined track"),
        (TrackChange(expect=_JPN_ENG, combine=(0, 1), default=0), "combined track"),
        (TrackChange(expect=_JPN_ENG), "nothing to change"),
        (TrackChange(expect=_JPN_ENG, default=0), "nothing to change"),
        (TrackChange(expect=_JPN_ENG, languages={1: "eng"}), "nothing to change"),
    ],
)
def test_invalid_changes_are_refused(tracks, change, message):
    with pytest.raises(TrackChangeError, match=message):
        validate_change(tracks, change)


@pytest.mark.parametrize(
    "change",
    [
        TrackChange(expect=_JPN_ENG, default=1),
        TrackChange(expect=_JPN_ENG, remove=frozenset({1})),
        TrackChange(expect=_JPN_ENG, languages={1: "und"}),
        TrackChange(expect=_JPN_ENG, combine=(1, 0), default="master"),
    ],
)
def test_real_changes_are_accepted(tracks, change):
    validate_change(tracks, change)


def test_a_title_is_compared_without_surrounding_space():
    titled = [replace(_track(0, "jpn", default=True), title=" Main "), _track(1, "jpn")]

    validate_change(titled, TrackChange(expect=(("jpn", "Main"), ("jpn", "")), default=1))
    with pytest.raises(TracksChanged):
        validate_change(titled, TrackChange(expect=(("jpn", ""), ("jpn", "Main")), default=1))


def test_a_title_is_read_whatever_the_case_of_the_tag_name():
    assert track_title({"TITLE": "Mix"}) == track_title({"name": "Mix"}) == "Mix"
    assert track_title({"language": "eng"}) is None and track_title(None) is None


def test_choosing_the_first_track_clears_a_second_default():
    both = [_track(0, "jpn", default=True), _track(1, "eng", default=True)]

    validate_change(both, TrackChange(expect=_JPN_ENG, default=0))


def _assert_untouched(path, digest):
    assert _digest(path) == digest
    assert [p.name for p in path.parent.iterdir()] == [path.name]


@pytest.mark.media
def test_unsupported_container_fails_and_leaves_the_file(tmp_path):
    path = tmp_path / "clip.avi"
    _ffmpeg(
        "-f", "lavfi", "-i", "testsrc=d=1:s=64x64:r=10", "-f", "lavfi", "-i", "sine=d=1",
        "-f", "lavfi", "-i", "sine=f=880:d=1", "-map", "0", "-map", "1", "-map", "2", path,
    )  # fmt: skip
    digest = _digest(path)

    with pytest.raises(TrackChangeError, match=r"\.avi"):
        _apply(path, TrackChange(expect=(("", None), ("", None)), default=1))

    _assert_untouched(path, digest)


@pytest.mark.media
def test_an_unreadable_file_is_refused(tmp_path):
    path = tmp_path / "broken.mkv"
    path.write_bytes(b"not a video")

    with pytest.raises(TrackChangeError, match="could not be read"):
        _apply(path, TrackChange(expect=_JPN_ENG, default=1))


@pytest.mark.media
def test_failed_ffmpeg_leaves_the_file_and_no_temp(clip, monkeypatch):
    digest = _digest(clip)
    monkeypatch.setattr(
        audio_tracks,
        "_command",
        lambda path, tmp, *a: ["sh", "-c", 'echo junk > "$0"; echo boom >&2; exit 1', tmp],
    )

    with pytest.raises(TrackChangeError, match="boom"):
        _apply(clip, TrackChange(expect=_JPN_ENG, default=1))

    _assert_untouched(clip, digest)


@pytest.mark.media
def test_a_shortened_result_never_replaces_the_file(clip, monkeypatch):
    digest = _digest(clip)
    monkeypatch.setattr(audio_tracks.media_length, "cut_short", lambda *a, **k: "came out short")

    with pytest.raises(TrackChangeError, match="came out short"):
        _apply(clip, TrackChange(expect=_JPN_ENG, default=1))

    _assert_untouched(clip, digest)


@pytest.mark.media
def test_a_tag_the_container_did_not_take_leaves_the_file(clip, monkeypatch):
    digest = _digest(clip)
    real = audio_tracks._command
    monkeypatch.setattr(
        audio_tracks,
        "_command",
        lambda *args: real(*args[:5], TrackChange(expect=args[5].expect), *args[6:]),
    )

    with pytest.raises(TrackChangeError, match="expected audio tracks"):
        _apply(clip, TrackChange(expect=_JPN_ENG, languages={0: "kor"}))

    _assert_untouched(clip, digest)


@pytest.mark.media
def test_cancel_leaves_the_file_and_no_temp(clip):
    digest = _digest(clip)
    seen = []

    def progress(fraction):
        seen.append(fraction)
        request_cancel(_JOB)

    try:
        with pytest.raises(TrackChangeError, match="Cancelled"):
            _apply(
                clip,
                TrackChange(expect=_JPN_ENG, default=1),
                job_id=_JOB,
                progress=progress,
            )
    finally:
        clear_cancel(_JOB)

    assert seen and all(0 < f <= 0.99 for f in seen)
    _assert_untouched(clip, digest)


@pytest.mark.media
def test_a_read_only_folder_is_refused_before_any_work(clip, monkeypatch):
    digest = _digest(clip)
    monkeypatch.setattr(audio_tracks, "unwritable_folder", lambda path: "Cannot write to it")

    with pytest.raises(TrackChangeError, match="Cannot write"):
        _apply(clip, TrackChange(expect=_JPN_ENG, default=1))

    _assert_untouched(clip, digest)


@pytest.mark.media
def test_mtime_is_kept(clip):
    os.utime(clip, (1_600_000_000, 1_600_000_000))

    _apply(clip, TrackChange(expect=_JPN_ENG, default=1))

    assert os.stat(clip).st_mtime == 1_600_000_000
    assert [p.name for p in clip.parent.iterdir()] == [clip.name]


def _bitmap_subtitle(folder):
    """A dvd_subtitle track in Matroska, converted from a hand-built one-picture PGS stream."""

    def segment(kind, data, at):
        return b"PG" + struct.pack(">IIBH", at, 0, kind, len(data)) + data

    def composition(objects):
        head = struct.pack(">HHBHBBBB", 160, 120, 0x10, 0, 0x80, 0, 0, objects)
        return head + struct.pack(">HBBHH", 0, 0, 0, 10, 10) * objects

    window = struct.pack(">BBHHHH", 1, 0, 10, 10, 8, 8)
    palette = bytes([0, 0, 1, 235, 128, 128, 255])
    runs = b"\x00\x88\x01\x00\x00" * 8
    picture = bytes([0, 0, 0, 0xC0]) + (len(runs) + 4).to_bytes(3, "big")
    picture += struct.pack(">HH", 8, 8) + runs
    shown = [(0x16, composition(1)), (0x17, window), (0x14, palette), (0x15, picture), (0x80, b"")]
    cleared = [(0x16, composition(0)), (0x17, window), (0x80, b"")]
    sup = folder / "s.sup"
    sup.write_bytes(
        b"".join(segment(k, d, 0) for k, d in shown)
        + b"".join(segment(k, d, 90000) for k, d in cleared)
    )
    out = folder / "bitmap.mkv"
    _ffmpeg("-fix_sub_duration", "-i", sup, "-c:s", "dvdsub", out)
    return out


def _refused(path, change, match, monkeypatch):
    """The change is refused before ffmpeg is run, and the file stays as it was."""
    digest = _digest(path)
    monkeypatch.setattr(audio_tracks, "_run", lambda *a: pytest.fail("ffmpeg was run"))

    with pytest.raises(TrackChangeError, match=match):
        _apply(path, change)

    assert _digest(path) == digest


@pytest.mark.media
def test_a_bitmap_subtitle_mp4_cannot_be_rewritten_with_is_not_dropped(tmp_path, monkeypatch):
    plain = _simple(tmp_path, "mp4")
    path = tmp_path / "vobsub.mp4"
    _ffmpeg(
        "-i", plain, "-i", _bitmap_subtitle(tmp_path), "-map", "0:v", "-map", "0:a",
        "-map", "1:s", "-c", "copy", path,
    )  # fmt: skip
    assert "dvd_subtitle" in [s["codec_name"] for s in _probe(path)["streams"]]

    _refused(
        path,
        TrackChange(expect=_UNTAGGED_ENG, default=1),
        r"subtitle stream \d+ \(dvd_subtitle\).*\.mp4",
        monkeypatch,
    )


_RELABEL = TrackChange(expect=(("", None),), languages={0: "kor"})


@pytest.mark.media
@pytest.mark.parametrize(("ext", "track"), [(".mov", "mebx"), (".mp4", "mebx"), (".m4v", "gpmd")])
def test_a_data_track_that_would_be_lost_refuses_the_file(tmp_path, monkeypatch, ext, track):
    path = _camera_file(tmp_path / f"in{ext}", track)

    _refused(path, _RELABEL, rf"data stream \d+ \({track}\).*\{ext}", monkeypatch)


@pytest.mark.media
@pytest.mark.parametrize(
    ("ext", "track"),
    [(".mov", "tmcd"), (".mp4", "tmcd"), (".m4v", "tmcd"), (".mov", "gpmd"), (".mp4", "gpmd")],
)
def test_data_tracks_the_container_holds_survive(tmp_path, ext, track):
    path = _camera_file(tmp_path / f"in{ext}", track)

    _apply(path, _RELABEL)

    assert _data_tags(path) == [track]
    assert _languages(path) == ["kor"]


@pytest.mark.media
def test_a_cover_mov_cannot_hold_refuses_the_file(tmp_path, monkeypatch):
    plain = _simple(tmp_path, "mp4")
    cover = tmp_path / "c.jpg"
    _ffmpeg("-f", "lavfi", "-i", "color=red:s=64x48", "-frames:v", "1", cover)
    built = tmp_path / "covered.mp4"
    _ffmpeg(
        "-i", plain, "-i", cover, "-map", "0:v", "-map", "0:a", "-map", "1",
        "-c", "copy", "-disposition:v:1", "attached_pic", built,
    )  # fmt: skip
    path = built.rename(tmp_path / "covered.mov")

    _refused(
        path,
        TrackChange(expect=_UNTAGGED_ENG, default=1),
        r"cover picture stream \d+ \(mjpeg\).*\.mov",
        monkeypatch,
    )


@pytest.mark.media
def test_an_unreadable_matroska_cover_refuses_the_file(clip, monkeypatch):
    monkeypatch.setattr(audio_tracks, "extract_covers", lambda *a: ["could not be read"])

    _refused(
        clip,
        TrackChange(expect=_JPN_ENG, default=1),
        r"cover picture stream \d+ \(mjpeg\).*\.mkv",
        monkeypatch,
    )


_ATOMS = {
    "----:com.apple.iTunes:MOOD": [MP4FreeForm(b"calm")],
    "tmpo": [90],
    "cnID": [7],
    "sonm": ["Sort name"],
    "\xa9ART": ["First", "Second"],
}


def _tagged(folder, ext):
    path = _simple(folder, ext)
    tagged = MP4(path)
    if tagged.tags is None:
        tagged.add_tags()
    tagged.tags.update(_ATOMS)
    tagged.save()
    return path


@pytest.mark.media
@pytest.mark.parametrize("ext", ["mp4", "mov", "m4v"])
def test_mp4_family_keeps_the_tags_ffmpeg_drops(tmp_path, ext):
    path = _tagged(tmp_path, ext)

    _apply(path, TrackChange(expect=_UNTAGGED_ENG, default=1))

    tags = MP4(path).tags
    assert {key: list(tags[key]) for key in _ATOMS} == _ATOMS
    assert [t.language for t in probe_tracks(str(path))] == ["eng", ""]
    assert _format_tags(path)["title"] == "Source title"
    assert len(_chapters(path)) == 2


@pytest.mark.media
def test_metadata_that_cannot_be_carried_over_fails_the_file(tmp_path, monkeypatch):
    path = _tagged(tmp_path, "mp4")
    digest = _digest(path)

    def broken(src, out):
        raise mp4_boxes.BoxError("no room")

    monkeypatch.setattr(audio_tracks.mp4_boxes, "restore_metadata", broken)

    with pytest.raises(TrackChangeError, match="metadata could not be copied"):
        _apply(path, TrackChange(expect=_UNTAGGED_ENG, default=1))

    assert _digest(path) == digest
    assert not [p for p in tmp_path.iterdir() if p.name.startswith(".")]


def _box(kind, payload):
    return struct.pack(">I4s", 8 + len(payload), kind) + payload


def _boxes(data):
    found, at = [], 0
    while at + 8 <= len(data):
        size, kind = struct.unpack_from(">I4s", data, at)
        if size == 1:
            size = struct.unpack_from(">Q", data, at + 8)[0]
        if size < 8:
            break
        found.append((kind, data[at : at + size]))
        at += size
    return found


def _rewrite_moov(path, edit, tail=b""):
    """Replace the children of `moov` with `edit(children)`. `moov` must be the last box, so that
    no chunk offset moves."""
    top = _boxes(path.read_bytes())
    assert top[-1][0] == b"moov"
    children = edit(_boxes(top[-1][1][8:]))
    moov = _box(b"moov", b"".join(box for _, box in children))
    path.write_bytes(b"".join(box for _, box in top[:-1]) + moov + tail)


def _add_udta(path, *added, tail=b""):
    def edit(children):
        udta = b"".join(box[8:] for kind, box in children if kind == b"udta")
        others = [c for c in children if c[0] != b"udta"]
        return [*others, (b"udta", _box(b"udta", udta + b"".join(added)))]

    _rewrite_moov(path, edit, tail)


def _metadata(path):
    """The movie-level metadata boxes: where each sits, and its bytes."""
    found = []
    for kind, box in _boxes(path.read_bytes()):
        if kind == b"uuid":
            found.append(("top", box))
        if kind != b"moov":
            continue
        for name, child in _boxes(box[8:]):
            if name == b"udta":
                found += [("udta", c) for _, c in _boxes(child[8:])]
            elif name in (b"meta", b"uuid"):
                found.append(("moov", child))
    return sorted(found)


def _names(path):
    return [(place, box[4:8]) for place, box in _metadata(path)]


_XMP = b"<?xpacket begin=''?><x:xmpmeta xmlns:x='adobe:ns:meta/'/>"
_XMP_UUID = bytes.fromhex("be7acfcb97a942e89c71999491e3afac")


@pytest.mark.media
@pytest.mark.parametrize("ext", ["mp4", "mov"])
def test_xmp_and_vendor_boxes_survive(tmp_path, ext):
    path = _simple(tmp_path, ext)
    _add_udta(
        path,
        _box(b"XMP_", _XMP),
        _box(b"FIRM", b"HD9.01"),
        tail=_box(b"uuid", _XMP_UUID + _XMP),
    )
    before = _metadata(path)
    assert {("udta", b"XMP_"), ("top", b"uuid")} <= set(_names(path))

    _apply(path, TrackChange(expect=_UNTAGGED_ENG, default=1))

    assert _metadata(path) == before
    assert [t.language for t in probe_tracks(str(path))] == ["eng", ""]


@pytest.mark.media
def test_an_android_gps_atom_stays_beside_its_keys(tmp_path):
    path = _simple(
        tmp_path, "mp4", "-movflags", "use_metadata_tags", "-metadata", "com.android.version=12"
    )
    place = b"+12.5000+034.5000/"
    gps = _box(b"\xa9xyz", struct.pack(">HH", len(place), 0x15C7) + place)
    _add_udta(path, gps)
    before, tags = _metadata(path), _format_tags(path)
    assert ("udta", gps) in before and tags["location"] == place.decode()

    _apply(path, TrackChange(expect=_UNTAGGED_ENG, default=1))

    assert _metadata(path) == before
    assert _format_tags(path) == tags


@pytest.mark.media
@pytest.mark.parametrize("ext", ["mp4", "mov"])
def test_keys_metadata_stays_where_it_was(tmp_path, ext):
    path = _simple(
        tmp_path,
        ext,
        "-movflags", "use_metadata_tags", "-metadata", "com.apple.quicktime.make=Maker",
        "-metadata", "mykey=v", "-metadata:s:a:1", "title=Commentary",
    )  # fmt: skip
    before, tags = _metadata(path), _format_tags(path)

    _apply(path, TrackChange(expect=_COMMENTARY, default=1))

    assert _metadata(path) == before
    assert _format_tags(path) == tags
    assert tags["com.apple.quicktime.make"] == "Maker" and tags["mykey"] == "v"
    assert [t.title for t in probe_tracks(str(path))] == ["Commentary", None]


@pytest.mark.media
def test_quicktime_keys_under_moov_stay_there(tmp_path):
    path = _simple(
        tmp_path,
        "mov",
        "-movflags", "use_metadata_tags", "-metadata", "com.apple.quicktime.make=Maker",
    )  # fmt: skip

    def as_an_iphone_writes_it(children):
        udta = next(box for kind, box in children if kind == b"udta")
        meta = next(box for kind, box in _boxes(udta[8:]) if kind == b"meta")
        rest = [c for c in children if c[0] != b"udta"]
        return [*rest, (b"meta", _box(b"meta", meta[12:]))]

    _rewrite_moov(path, as_an_iphone_writes_it)
    before = _metadata(path)
    assert _names(path) == [("moov", b"meta")]

    _apply(path, TrackChange(expect=_UNTAGGED_ENG, default=1))

    assert _metadata(path) == before
    assert _format_tags(path)["com.apple.quicktime.make"] == "Maker"


def _video_digest(path):
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:v", "-c", "copy", "-f", "md5", "-"],
        check=True,
        capture_output=True,
    ).stdout


@pytest.mark.media
@pytest.mark.parametrize(
    ("ext", "faststart"), [("mp4", True), ("mp4", False), ("mov", True), ("m4v", False)]
)
def test_the_file_layout_is_kept(tmp_path, ext, faststart):
    flags = ["-movflags", "faststart"] if faststart else []
    source = _simple(tmp_path, "mov" if ext == "mov" else "mp4", *flags)
    path = source.rename(tmp_path / f"layout.{ext}")
    video, chapters = _video_digest(path), _chapters(path)

    _apply(path, TrackChange(expect=_UNTAGGED_ENG, default=1))

    order = [kind for kind, _ in _boxes(path.read_bytes())]
    assert (order.index(b"moov") < order.index(b"mdat")) is faststart
    assert _video_digest(path) == video and _chapters(path) == chapters
    decoded = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-map", "0", "-c:s", "copy", "-f", "null", "-"],
        capture_output=True,
        check=True,
    )
    assert decoded.stderr == b""


@pytest.mark.parametrize(("kind", "fmt"), [(b"stco", ">I"), (b"co64", ">Q")])
def test_chunk_offsets_move_with_the_movie_data(kind, fmt):
    def moov(*offsets):
        table = struct.pack(">II", 0, len(offsets)) + b"".join(struct.pack(fmt, o) for o in offsets)
        inner = _box(b"stbl", _box(kind, table))
        return _box(b"moov", _box(b"trak", _box(b"mdia", _box(b"minf", inner))))

    assert mp4_boxes.shift_chunks(moov(48, 4000), 100) == moov(148, 4100)


def test_an_offset_that_no_longer_fits_is_an_error():
    table = struct.pack(">III", 0, 1, 2**32 - 10)
    moov = _box(b"moov", _box(b"trak", _box(b"stco", table)))

    with pytest.raises(mp4_boxes.BoxError):
        mp4_boxes.shift_chunks(moov, 100)


@pytest.mark.media
def test_a_metadata_box_that_would_go_missing_refuses_the_file(tmp_path, monkeypatch):
    path = _simple(tmp_path, "mp4")
    _add_udta(path, _box(b"XMP_", _XMP))
    digest = _digest(path)
    monkeypatch.setattr(audio_tracks.mp4_boxes, "restore_metadata", lambda src, out: None)

    with pytest.raises(TrackChangeError, match="XMP_"):
        _apply(path, TrackChange(expect=_UNTAGGED_ENG, default=1))

    assert _digest(path) == digest


@pytest.mark.media
def test_a_tag_that_would_go_missing_refuses_the_file(clip, monkeypatch):
    digest = _digest(clip)
    real = audio_tracks._command

    def forgetful(*args):
        *cmd, out = real(*args)
        return [*cmd, "-metadata", "title=", out]

    monkeypatch.setattr(audio_tracks, "_command", forgetful)

    with pytest.raises(TrackChangeError, match="'title' would be lost"):
        _apply(clip, TrackChange(expect=_JPN_ENG, default=1))

    assert _digest(clip) == digest


@pytest.mark.parametrize(
    ("sources", "ext", "kbps", "expected"),
    [
        ([("aac", 2), ("flac", 2)], ".mkv", None, ["-c:a:1", "aac", "-b:a:1", "192k"]),
        ([("aac", 6), ("aac", 2)], ".mp4", None, ["-c:a:1", "aac", "-b:a:1", "384k"]),
        ([("aac", 1), ("aac", 1)], ".mov", None, ["-c:a:1", "aac", "-b:a:1", "192k"]),
        ([("flac", 6), ("pcm_s16le", 2)], ".mkv", None, ["-c:a:1", "flac"]),
        ([("flac", 2), ("flac", 2)], ".mp4", None, ["-c:a:1", "aac", "-b:a:1", "192k"]),
        ([("flac", 6), ("flac", 2)], ".webm", None, ["-c:a:1", "libopus", "-b:a:1", "192k"]),
        ([("aac", 2), ("aac", 2)], ".m4v", 128, ["-c:a:1", "aac", "-b:a:1", "128k"]),
    ],
)
def test_the_master_codec(sources, ext, kbps, expected):
    assert master_codec_args(sources, ext, "1", kbps) == expected


def test_the_mix_takes_the_widest_layout():
    inputs = [MixInput("1:a:0", 2, "stereo"), MixInput("2:a:2", 6, "5.1(side)")]

    graph = mix_filter(inputs, "mix", "aac")

    assert graph.count("channel_layouts=5.1[") == 2
    assert graph.startswith("[1:a:0]") and "[2:a:2]" in graph and graph.endswith("[mix]")
    assert "amix=inputs=2:normalize=0:duration=longest" in graph and "pan=" not in graph


@pytest.mark.parametrize(
    ("inputs", "expected"),
    [
        # A track that names no layout gets the one ffmpeg assumes for its channel count.
        ([(3, None), (2, "stereo")], "2.1"),
        ([(4, "unknown"), (2, "stereo")], "4.0"),
        ([(3, "3 channels (FL+FR+LFE)"), (2, "stereo")], "FL+FR+LFE"),
        # TrueHD calls some plain two-channel tracks a downmix.
        ([(2, "downmix"), (2, "stereo")], "stereo"),
        # A mono track has no place of its own: it is heard through the front.
        ([(1, "mono"), (2, "stereo")], "stereo"),
        ([(1, "mono"), (1, "mono")], "mono"),
        ([(1, "mono"), (4, "quad")], "quad"),
        # Speakers the widest track lacks widen the mix.
        ([(5, "5.0"), (3, "2.1")], "5.1"),
        ([(3, "3.0"), (3, "2.1")], "5.1"),
        ([(3, "3.0"), (3, "3 channels (FL+FR+LFE)")], "5.1"),
        ([(4, "quad"), (3, "3.0")], "5.1"),
        ([(4, "3.1"), (4, "quad")], "5.1"),
        ([(5, "4.1"), (5, "5.0")], "6.1"),
        ([(6, "5.1"), (4, "4.0")], "6.1"),
        ([(6, "hexagonal"), (3, "2.1")], "6.1"),
        ([(7, "6.1"), (6, "5.1(side)")], "6.1"),
        ([(7, "7.0"), (7, "6.1")], "7.1"),
    ],
)
def test_the_mix_layout_holds_every_speaker(inputs, expected):
    inputs = [MixInput(f"{n}:a:0", *i) for n, i in enumerate(inputs)]

    assert mix_layout(inputs, "flac") == expected


@pytest.mark.parametrize(
    "layouts", [[(8, "7.1(wide)"), (8, "7.1")], [(8, "cube"), (2, "binaural")]]
)
def test_speakers_no_layout_holds_together_are_refused(layouts):
    inputs = [MixInput(f"{n}:a:0", *i) for n, i in enumerate(layouts)]

    with pytest.raises(ValueError, match="cannot be combined without losing a speaker"):
        mix_layout(inputs, "aac")


@pytest.mark.media
def test_the_speaker_table_agrees_with_ffmpeg():
    listed = subprocess.run(
        ["ffmpeg", "-v", "error", "-layouts"], check=True, capture_output=True, text=True
    ).stdout.split("Standard channel layouts:")[1]
    ffmpeg = dict(line.split()[:2] for line in listed.splitlines()[2:] if line)

    assert audio_mix.SPEAKERS == {name: ffmpeg[name] for name in audio_mix.SPEAKERS}


@pytest.mark.parametrize(
    ("layout", "channels", "codec", "expected"),
    [
        ("3.1", 4, "aac", "5.1"),
        ("4.1", 5, "aac", "5.1"),
        ("3.1", 4, "flac", "3.1"),
        ("4.1", 5, "flac", "4.1"),
        ("6.1", 7, "aac", "6.1"),
    ],
)
def test_aac_takes_3_1_and_4_1_as_5_1(layout, channels, codec, expected):
    assert mix_layout([MixInput("1:a:0", channels, layout)], codec) == expected


@pytest.mark.parametrize(
    ("codec", "profile", "expected"),
    [
        ("dts", "DTS-HD MA", "dts_hd_ma"),
        ("dts", "DTS-HD MA + DTS:X", "dts_hd_ma"),
        ("dts", "DTS-HD HRA", "dts"),
        ("dts", "DTS", "dts"),
        ("dts", None, "dts"),
        ("aac", "LC", "aac"),
    ],
)
def test_dts_hd_master_audio_counts_as_lossless(codec, profile, expected):
    assert codec_id(codec, profile) == expected
    lossless = master_codec_args([(expected, 6), ("flac", 2)], ".mkv", "0") == ["-c:a:0", "flac"]
    assert lossless is (expected == "dts_hd_ma")


def _tone(freq, volume=0.25):
    return f"{volume}*sin(2*PI*{freq}*t)"


def _layers(folder, *sources, name="layers.mkv", codec="flac", seconds=4, extra=()):
    """A picture plus one audio track per lavfi source: an expression, or (input args...)."""
    args = ["-f", "lavfi", "-i", f"testsrc=d={seconds}:s=160x120:r=10"]
    for source in sources:
        if isinstance(source, str):
            source = ("-f", "lavfi", "-i", f"aevalsrc={source}:d={seconds}")
        args += source
    maps = [a for n in range(len(sources) + 1) for a in ("-map", str(n))]
    path = folder / name
    _ffmpeg(*args, *maps, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", codec, *extra, path)
    return path


def _combine(path, tracks=(0, 1), **kwargs):
    expect = tuple((t.language, t.title) for t in probe_tracks(str(path)))
    _apply(path, TrackChange(expect=expect, combine=tracks, **kwargs))


def _samples(path, track=0):
    """Audio track `track` decoded to floats, one column per channel."""
    channels = _audio(path)[track]["channels"]
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-map", f"0:a:{track}", "-f", "f32le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, channels)


def _level(samples, freq, rate):
    """Amplitude of the `freq` tone in one channel."""
    t = np.arange(len(samples)) / rate
    return 2 * abs(np.dot(samples, np.exp(-2j * np.pi * freq * t))) / len(samples)


def _db(samples):
    return 20 * np.log10(np.sqrt(np.mean(np.square(samples, dtype=np.float64))))


@pytest.mark.media
@pytest.mark.parametrize("codec", ["flac", "aac"])
def test_a_lone_layer_keeps_its_volume_beside_a_silent_one(tmp_path, codec):
    path = _layers(tmp_path, _tone(440), "0", codec=codec)
    before = _db(_samples(path, 0))

    _combine(path)

    assert len(_audio(path)) == 1
    assert _db(_samples(path)) == pytest.approx(before, abs=0.5)


@pytest.mark.media
def test_two_loud_layers_do_not_clip_and_keep_the_length(tmp_path):
    path = _layers(tmp_path, _tone(440, 0.9), _tone(660, 0.9))
    before = media_length.packet_length(str(path), audio=(0, 1))

    _combine(path)

    loud = np.abs(_samples(path)[:, 0]) >= 0.999
    # A clipped sum holds full scale for many samples in a row.
    assert not np.any(loud[:-3] & loud[1:-2] & loud[2:-1] & loud[3:])
    assert media_length.packet_length(str(path), audio=(0,)) == pytest.approx(before, abs=0.05)


@pytest.mark.media
def test_surround_and_stereo_mix_into_surround_with_every_tone(tmp_path):
    surround = (300, 400, 500, 60, 700, 800)
    path = _layers(
        tmp_path,
        "'" + "|".join(_tone(f, 0.2) for f in surround) + "':c=5.1",
        "'" + _tone(1000, 0.2) + "|" + _tone(1200, 0.2) + "':c=stereo",
        codec="aac",
        name="surround.mp4",
    )

    _combine(path)

    (master,) = _audio(path)
    assert master["channels"] == 6 and master["codec_name"] == "aac"
    mixed = _samples(path)
    rate = int(master["sample_rate"])
    for channel, freq in [*enumerate(surround), (0, 1000), (1, 1200)]:
        assert _level(mixed[:, channel], freq, rate) == pytest.approx(0.2, abs=0.04), freq


@pytest.mark.media
@pytest.mark.parametrize("rates", [(44100, 48000), (48000, 44100)])
def test_different_rates_keep_the_higher_one_and_the_longest_length(tmp_path, rates):
    short, long = (
        ("-f", "lavfi", "-i", f"sine=f={freq}:r={rate}:d={seconds}")
        for freq, rate, seconds in ((440, rates[0], 3), (880, rates[1], 5))
    )
    path = _layers(tmp_path, short, long, seconds=4)

    _combine(path)

    (master,) = _audio(path)
    assert master["sample_rate"] == "48000"
    assert media_length.packet_length(str(path), audio=(0,)) == pytest.approx(5, abs=0.05)


@pytest.mark.media
def test_a_layer_that_starts_late_stays_late(tmp_path):
    late = ("-itsoffset", "2", "-f", "lavfi", "-i", "sine=f=880:d=2")
    path = _layers(tmp_path, _tone(440), late)

    _combine(path)

    mixed = _samples(path)[:, 0]
    rate = int(_audio(path)[0]["sample_rate"])
    assert _level(mixed[:rate], 880, rate) < 0.01
    assert _level(mixed[int(2.5 * rate) : int(3.5 * rate)], 880, rate) > 0.08


@pytest.fixture
def three(tmp_path):
    """MKV with jpn (default), eng and a second jpn track."""
    return _layers(
        tmp_path,
        _tone(440),
        _tone(660),
        _tone(880),
        extra=[
            *("-metadata:s:a:0", "language=jpn", "-metadata:s:a:0", "title=Voice"),
            *("-metadata:s:a:1", "language=eng"),
            *("-metadata:s:a:2", "language=jpn"),
            *("-disposition:a:0", "default", "-disposition:a:1", "0", "-disposition:a:2", "0"),
        ],
    )


@pytest.mark.media
@pytest.mark.parametrize(
    ("combine", "extra", "languages", "defaults"),
    [
        ((1, 2), {}, ["jpn", "mul"], [1, 0]),
        ((0, 1), {}, ["mul", "jpn"], [1, 0]),
        ((0, 2), {}, ["jpn", "eng"], [1, 0]),
        ((1, 2), {"default": "master"}, ["mul", "jpn"], [1, 0]),
        ((0, 2), {"default": 1}, ["eng", "jpn"], [1, 0]),
        ((1, 2), {"languages": {2: "eng"}}, ["jpn", "eng"], [1, 0]),
    ],
)
def test_the_combined_track_takes_its_place_flag_and_language(
    three, combine, extra, languages, defaults
):
    _combine(three, combine, **extra)

    assert _languages(three) == languages
    assert _defaults(three) == defaults


@pytest.mark.media
def test_the_combined_track_inherits_no_title(three):
    _combine(three, (0, 1))

    master, other = _audio(three)
    assert "title" not in _tags(master) and master["codec_name"] == "flac"
    assert _level(_samples(three, 1)[:, 0], 880, 44100) == pytest.approx(0.25, abs=0.01)


@pytest.mark.media
def test_combined_untagged_tracks_stay_untagged(tmp_path):
    path = _layers(tmp_path, _tone(440), _tone(660))

    _combine(path)

    assert [t.language for t in probe_tracks(str(path))] == [""]
    assert _defaults(path) == [1]


@pytest.mark.media
def test_combining_with_no_default_hands_out_none(tmp_path):
    path = _layers(
        tmp_path,
        _tone(440),
        _tone(660),
        _tone(880),
        extra=["-disposition:a:0", "0", "-disposition:a:1", "0", "-disposition:a:2", "0"],
    )

    _combine(path, (1, 2))

    assert _defaults(path) == [0, 0]


@pytest.mark.media
def test_combining_keeps_every_other_stream(clip):
    before, chapters = _others(clip), _chapters(clip)

    _combine(clip)

    assert _others(clip) == before and _chapters(clip) == chapters
    assert _format_tags(clip)["title"] == "Source title"
    assert _languages(clip) == ["mul"] and _defaults(clip) == [1]
    assert [p.name for p in clip.parent.iterdir()] == [clip.name]


@pytest.mark.media
@pytest.mark.parametrize(
    ("ext", "codec"),
    [("mkv", "aac"), ("mp4", "aac"), ("mov", "aac"), ("m4v", "aac"), ("webm", "opus")],
)
def test_combining_in_every_container(tmp_path, ext, codec):
    path = _simple(tmp_path, ext)
    before, chapters = _others(path), _chapters(path)

    _combine(path)

    assert _codecs(path) == [codec]
    # The sources were untagged and English; QuickTime has no code for "multiple".
    assert [t.language for t in probe_tracks(str(path))] == ["" if ext == "mov" else "mul"]
    assert _defaults(path) == [1]
    assert _others(path) == before and _chapters(path) == chapters


@pytest.mark.media
def test_combining_keeps_the_mp4_metadata_boxes(tmp_path):
    path = _tagged(tmp_path, "mp4")

    _combine(path)

    tags = MP4(path).tags
    assert {key: list(tags[key]) for key in _ATOMS} == _ATOMS


@pytest.mark.media
def test_a_layer_that_cannot_be_decoded_refuses_the_file(tmp_path):
    path = _layers(tmp_path, _tone(440), _tone(880), codec="aac")
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:1", "-show_entries", "packet=pos,size"]
        + ["-of", "json", str(path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    data = bytearray(path.read_bytes())
    for packet in json.loads(out)["packets"][::2]:
        start, size = int(packet["pos"]) + 8, int(packet["size"]) - 8
        data[start : start + size] = hashlib.shake_256(bytes(str(start), "ascii")).digest(size)
    path.write_bytes(data)
    digest = _digest(path)

    with pytest.raises(TrackChangeError, match="decoded cleanly"):
        _combine(path)

    _assert_untouched(path, digest)


@pytest.mark.media
def test_a_short_combined_track_never_replaces_the_originals(tmp_path, monkeypatch):
    path = _layers(tmp_path, _tone(440), _tone(880))
    digest = _digest(path)
    real = audio_tracks.mix_filter
    monkeypatch.setattr(
        audio_tracks,
        "mix_filter",
        lambda inputs, out, codec: real(inputs, out, codec).replace(
            f"[{out}]", f",atrim=end=1[{out}]"
        ),
    )

    with pytest.raises(TrackChangeError, match="combined track came out 1 s"):
        _combine(path)

    _assert_untouched(path, digest)


def _speakers(layout, freqs):
    """A lavfi source for `layout` with one tone per speaker."""
    return "'" + "|".join(_tone(f, 0.2) for f in freqs) + f"':c={layout}"


_STEREO = (1000, 1200)


@pytest.mark.media
@pytest.mark.parametrize(
    ("name", "codec", "first", "freqs", "second", "layout", "lfe"),
    [
        ("a.mp4", "aac", "2.1", (300, 400, 60), "stereo", "2.1", 2),
        ("a.mkv", "flac", "4.1", (300, 400, 500, 60, 700), "stereo", "4.1", 3),
        ("a.mp4", "aac", "5.1(side)", (300, 400, 500, 60, 700, 800), "stereo", "5.1", 3),
        # The narrower track's LFE has to fit beside the wider track's speakers.
        ("a.mkv", "flac", "5.0", (300, 400, 500, 700, 800), "2.1", "5.1", 3),
    ],
)
def test_every_lfe_survives_the_mix(tmp_path, name, codec, first, freqs, second, layout, lfe):
    other = (1000, 1200) if second == "stereo" else (1000, 1200, 60)
    path = _layers(
        tmp_path, _speakers(first, freqs), _speakers(second, other), name=name, codec=codec
    )

    _combine(path)

    (master,) = _audio(path)
    assert master["channel_layout"] == layout
    mixed = _samples(path)
    rate = int(master["sample_rate"])
    assert _level(mixed[:, lfe], 60, rate) > 0.15
    assert _level(mixed[:, 0], 300, rate) > 0.15 and _level(mixed[:, 0], 1000, rate) > 0.15


@pytest.mark.media
@pytest.mark.parametrize(
    ("name", "first", "freqs", "rear"),
    [
        ("a.mp4", "3.1", (300, 400, 500, 60), None),
        ("a.mov", "4.1", (300, 400, 500, 60, 700), 700),
        ("a.mkv", "4.1", (300, 400, 500, 60, 700), 700),
    ],
)
def test_3_1_and_4_1_go_into_5_1_when_the_new_track_is_aac(tmp_path, name, first, freqs, rear):
    # One lossy layer makes the MKV case AAC; MP4 and MOV keep these layouts only in PCM here.
    mkv = name == "a.mkv"
    path = _layers(
        tmp_path,
        _speakers(first, freqs),
        _speakers("stereo", _STEREO),
        name=name,
        codec="flac" if mkv else "pcm_s16le",
        extra=["-c:a:1", "aac"] if mkv else [],
    )

    _combine(path)

    (master,) = _audio(path)
    assert master["codec_name"] == "aac" and master["channel_layout"] == "5.1"
    mixed = _samples(path)
    rate = int(master["sample_rate"])
    # 5.1 is FL, FR, FC, LFE, BL, BR.
    for channel, freq in enumerate((300, 400, 500, 60)):
        assert _level(mixed[:, channel], freq, rate) == pytest.approx(0.2, abs=0.04), freq
    assert _level(mixed[:, 0], 1000, rate) == pytest.approx(0.2, abs=0.04)
    for channel in (4, 5):
        if rear is None:
            assert np.abs(mixed[:, channel]).max() < 0.01
        else:
            assert _level(mixed[:, channel], rear, rate) == pytest.approx(0.2 * 0.707, abs=0.02)


@pytest.mark.media
@pytest.mark.parametrize(
    ("first", "second", "layout", "channels", "second_codec"),
    [
        # What each output channel must hold, in the output layout's order.
        (
            ("4.1", (300, 400, 500, 60, 700)),
            ("5.0", (1000, 1100, 1200, 1300, 1400)),
            "6.1",
            # FL, FR, FC, LFE, BC, SL, SR
            [(300, 1000), (400, 1100), (500, 1200), (60,), (700,), (1300,), (1400,)],
            "aac",
        ),
        (
            ("3.1", (300, 400, 500, 60)),
            ("quad", (1000, 1100, 1300, 1400)),
            "5.1",
            # FL, FR, FC, LFE, BL, BR
            [(300, 1000), (400, 1100), (500,), (60,), (1300,), (1400,)],
            "flac",
        ),
        (
            ("2.1", (300, 400, 60)),
            ("3.0", (1000, 1100, 1200)),
            "5.1",
            [(300, 1000), (400, 1100), (1200,), (60,), (), ()],
            "flac",
        ),
    ],
    ids=["4.1+5.0", "3.1+quad", "2.1+3.0"],
)
def test_unlike_layouts_keep_every_speaker_in_its_place(
    tmp_path, first, second, layout, channels, second_codec
):
    path = _layers(tmp_path, _speakers(*first), _speakers(*second), extra=["-c:a:1", second_codec])

    _combine(path)

    (master,) = _audio(path)
    assert master["codec_name"] == second_codec
    mixed = _samples(path)
    assert mixed.shape[1] == len(channels)
    rate = int(master["sample_rate"])
    every = {freq for heard in channels for freq in heard}
    for channel, heard in enumerate(channels):
        for freq in every:
            level = _level(mixed[:, channel], freq, rate)
            expected = 0.2 if freq in heard else 0
            assert level == pytest.approx(expected, abs=0.04), (layout, channel, freq)


@pytest.mark.media
def test_hexagonal_rears_move_to_the_sides_of_6_1(tmp_path):
    path = _layers(
        tmp_path,
        _speakers("hexagonal", (300, 400, 500, 600, 700, 800)),
        _speakers("2.1", (1000, 1100, 60)),
    )

    _combine(path)

    mixed = _samples(path)
    rate = int(_audio(path)[0]["sample_rate"])
    # 6.1 is FL, FR, FC, LFE, BC, SL, SR; hexagonal is FL, FR, FC, BL, BR, BC.
    for channel, freq in [(0, 300), (1, 400), (2, 500), (3, 60), (4, 800), (5, 600), (6, 700)]:
        assert _level(mixed[:, channel], freq, rate) == pytest.approx(0.2, abs=0.04), freq


@pytest.mark.media
def test_a_layout_the_encoder_cannot_label_refuses_the_file(tmp_path):
    path = _layers(
        tmp_path,
        _speakers("7.1(wide)", (300, 400, 500, 60, 700, 800, 900, 950)),
        _speakers("stereo", _STEREO),
        extra=["-c:a:1", "aac"],
    )
    digest = _digest(path)

    with pytest.raises(TrackChangeError, match=r"keep the 7\.1\(wide\) layout"):
        _combine(path)

    _assert_untouched(path, digest)


@pytest.mark.media
def test_a_track_starting_over_a_minute_late_is_refused_before_ffmpeg(tmp_path, monkeypatch):
    late = ("-itsoffset", "150", "-f", "lavfi", "-i", "sine=f=880:r=48000:d=2")
    path = _layers(tmp_path, _tone(440), late, codec="aac", seconds=155)
    digest = _digest(path)
    monkeypatch.setattr(audio_tracks, "_run", lambda *a: pytest.fail("ffmpeg was run"))

    with pytest.raises(TrackChangeError, match="track 2 starts 2 minutes into the file"):
        _combine(path)

    _assert_untouched(path, digest)


@pytest.mark.media
@pytest.mark.parametrize("name", ["late.mkv", "late.mp4"])
def test_a_track_starting_well_into_the_file_keeps_its_place(tmp_path, name):
    late = ("-itsoffset", "5.5", "-f", "lavfi", "-i", "sine=f=880:r=48000:d=2")
    path = _layers(tmp_path, "0", late, name=name, codec="aac", seconds=10)

    _combine(path)

    mixed = _samples(path)[:, 0]
    rate = int(_audio(path)[0]["sample_rate"])
    heard = np.flatnonzero(np.abs(mixed) > 0.05)
    assert heard[0] / rate == pytest.approx(5.5, abs=0.01)
    assert heard[-1] / rate == pytest.approx(7.5, abs=0.01)


def _peak_memory(monkeypatch):
    """Make the engine's ffmpeg report its peak memory, in KiB, into the returned list."""
    peaks = []

    def measured(cmd, size, job_id, progress):
        *args, out = cmd
        done = subprocess.run(
            reporting_memory([*args, "-v", "info", out]),
            check=False,
            capture_output=True,
            text=True,
            timeout=300,
        )
        assert done.returncode == 0, done.stderr[-2000:]
        peaks.append(peak_memory(done.stderr))

    monkeypatch.setattr(audio_tracks, "_run", measured)
    return peaks


@pytest.mark.media
def test_a_much_shorter_track_does_not_fill_memory(tmp_path, monkeypatch):
    peaks = _peak_memory(monkeypatch)

    for seconds in (SHORT, LONG):
        path = uneven_tracks(tmp_path / f"{seconds}.mkv", seconds)
        _combine(path)
        assert media_length.packet_length(path, audio=(0,)) == pytest.approx(seconds, abs=0.1)

    assert_length_costs_no_memory(*peaks)


@pytest.mark.media
def test_a_dts_hd_master_audio_layer_is_mixed_losslessly(tmp_path, monkeypatch):
    # ffmpeg only encodes the DTS core, so the probe stands in for a Master Audio track.
    path = _layers(tmp_path, _tone(440), _tone(660), codec="dca", extra=["-strict", "-2"])
    real = audio_tracks._probe

    def master_audio(probed):
        streams, tags = real(probed)
        for s in streams:
            if probed == str(path) and s["codec_type"] == "audio":
                assert s["profile"] == "DTS"
                s["profile"] = "DTS-HD MA"
        return streams, tags

    monkeypatch.setattr(audio_tracks, "_probe", master_audio)

    _combine(path)

    assert _codecs(path) == ["flac"]


@pytest.mark.media
@pytest.mark.parametrize(
    ("change", "defaults"),
    [
        ({"combine": (1, 2)}, [1, 0]),
        ({"combine": (0, 1)}, [1, 0]),
        ({"remove": frozenset({1})}, [1, 0]),
        ({"languages": {1: "kor"}}, [1, 0, 0]),
    ],
)
def test_a_change_leaves_one_default_at_most(tmp_path, change, defaults):
    flags = ("default", "0", "default")
    path = _layers(
        tmp_path,
        _tone(440),
        _tone(660),
        _tone(880),
        extra=[a for n, flag in enumerate(flags) for a in (f"-disposition:a:{n}", flag)],
    )
    assert _defaults(path) == [1, 0, 1]

    _apply(path, TrackChange(expect=(("", None),) * 3, **change))

    assert _defaults(path) == defaults


def test_a_second_default_alone_is_nothing_to_change():
    both = [_track(0, "jpn", default=True), _track(1, "eng", default=True)]

    with pytest.raises(TrackChangeError, match="nothing to change"):
        validate_change(both, TrackChange(expect=_JPN_ENG, languages={0: "jpn"}))


@pytest.mark.media
def test_ac3_layers_are_decoded_without_dynamic_range_compression(tmp_path, monkeypatch):
    path = _layers(
        tmp_path,
        _tone(440),
        _tone(660),
        _tone(880),
        codec="ac3",
        extra=["-c:a:1", "eac3", "-c:a:2", "aac"],
    )
    real, commands = audio_tracks._command, []

    def recorded(*args):
        commands.append(real(*args))
        return commands[-1]

    monkeypatch.setattr(audio_tracks, "_command", recorded)

    _combine(path, (0, 1, 2))

    (cmd,) = commands
    inputs = [i for i, arg in enumerate(cmd) if arg == "-i"]
    # The first input is what gets copied; then one per mixed track.
    assert [cmd[i - 2 : i] == ["-drc_scale", "0"] for i in inputs] == [False, True, True, False]


@pytest.mark.media
def test_combining_a_transport_stream_named_mp4_is_refused(tmp_path):
    path = _layers(
        tmp_path, _tone(440), _tone(880), name="a.mp4", codec="aac", extra=["-f", "mpegts"]
    )
    digest = _digest(path)

    with pytest.raises(TrackChangeError, match="would lose its sync with the picture"):
        _combine(path)

    _assert_untouched(path, digest)


def test_the_formats_refused_are_the_ones_ffmpeg_shifts_per_input():
    class Demuxer(ctypes.Structure):
        _fields_ = [
            ("name", ctypes.c_char_p),
            ("long_name", ctypes.c_char_p),
            ("flags", ctypes.c_int),
        ]

    found = glob.glob("/usr/lib/jellyfin-ffmpeg/lib/libavformat.so*")
    library = found[0] if found else ctypes.util.find_library("avformat")
    if not library:
        pytest.skip("libavformat cannot be loaded here")
    lib = ctypes.CDLL(library)
    lib.av_demuxer_iterate.restype = ctypes.POINTER(Demuxer)
    lib.av_demuxer_iterate.argtypes = [ctypes.POINTER(ctypes.c_void_p)]
    state, shifted = ctypes.c_void_p(), set()
    while demuxer := lib.av_demuxer_iterate(ctypes.byref(state)):
        if demuxer.contents.flags & 0x200:  # AVFMT_TS_DISCONT
            shifted.add(demuxer.contents.name.decode())

    assert audio_combine.OWN_START_FORMATS == shifted


def _with_a_longer_dub(folder):
    path = folder / "long.mkv"
    _ffmpeg(
        "-f", "lavfi", "-i", "testsrc=duration=4:size=160x120:rate=10",
        "-f", "lavfi", "-i", "sine=duration=4:frequency=440",
        "-f", "lavfi", "-i", "sine=duration=9:frequency=880",
        "-map", "0:v", "-map", "1:a", "-map", "2:a",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
        "-metadata:s:a:0", "language=jpn", "-metadata:s:a:1", "language=eng",
        path,
    )  # fmt: skip
    return path


@pytest.mark.media
def test_a_track_much_longer_than_the_rest_can_be_removed(tmp_path):
    path = _with_a_longer_dub(tmp_path)

    _apply(path, TrackChange(expect=_JPN_ENG, remove=frozenset({1})))

    assert _languages(path) == ["jpn"]


@pytest.mark.media
def test_a_file_that_changes_while_it_is_worked_on_is_left_alone(clip):
    newer = clip.read_bytes() + b"newer"

    def replaced_meanwhile(fraction):
        clip.write_bytes(newer)

    with pytest.raises(TrackChangeError, match="changed while"):
        _apply(clip, TrackChange(expect=_JPN_ENG, default=1), progress=replaced_meanwhile)

    assert clip.read_bytes() == newer
