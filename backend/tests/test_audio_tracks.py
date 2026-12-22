import hashlib
import json
import os
import struct
import subprocess
from dataclasses import replace

import pytest
from mutagen.mp4 import MP4, MP4FreeForm

from app.services import audio_tracks, mp4_boxes
from app.services.audio_mix import normalize_language, track_title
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


def test_remove_keeps_every_other_stream(clip):
    before, chapters = _others(clip), _chapters(clip)

    _apply(clip, TrackChange(expect=_JPN_ENG, remove=frozenset({1})))

    assert _others(clip) == before and _chapters(clip) == chapters
    assert _codecs(clip) == ["aac"]
    assert _probe(clip)["format"]["tags"]["title"] == "Source title"


def test_removing_the_default_makes_the_first_remaining_default(clip):
    _apply(clip, TrackChange(expect=_JPN_ENG, remove=frozenset({1})))

    assert _languages(clip) == ["jpn"]
    assert _defaults(clip) == [1]


def test_set_language_writes_the_tag_without_reencoding(clip):
    before = [(s["codec_name"], s["nb_read_packets"]) for s in _audio(clip)]

    _apply(clip, TrackChange(expect=_JPN_ENG, languages={0: "kor"}))

    assert _languages(clip) == ["kor", "eng"]
    assert [(s["codec_name"], s["nb_read_packets"]) for s in _audio(clip)] == before
    assert _defaults(clip) == [0, 1]


def test_a_language_change_does_not_hand_out_a_default(tmp_path):
    path = _simple(tmp_path, "mkv", "-disposition:a:0", "0")
    assert _defaults(path) == [0, 0]

    _apply(path, TrackChange(expect=_UNTAGGED_ENG, languages={0: "jpn"}))

    assert _defaults(path) == [0, 0]
    assert [s["disposition"]["default"] for s in _probe(path)["streams"]] == [0, 0, 0, 0]


@pytest.mark.parametrize("ext", ["mkv", "mp4", "mov", "m4v", "webm"])
def test_an_untagged_track_still_reads_as_untagged_after_a_change(tmp_path, ext):
    path = _simple(tmp_path, ext)
    before, chapters = _others(path), _chapters(path)

    notes = _apply(path, TrackChange(expect=_UNTAGGED_ENG, default=1))

    assert [t.language for t in probe_tracks(str(path))] == ["eng", ""]
    assert [t.default for t in probe_tracks(str(path))] == [True, False]
    assert _others(path) == before and _chapters(path) == chapters
    assert notes == []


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
        (TrackChange(expect=_JPN_ENG, combine=(0, 1)), "not supported"),
        (TrackChange(expect=_JPN_ENG, default="master"), "not supported"),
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


def test_an_unreadable_file_is_refused(tmp_path):
    path = tmp_path / "broken.mkv"
    path.write_bytes(b"not a video")

    with pytest.raises(TrackChangeError, match="could not be read"):
        _apply(path, TrackChange(expect=_JPN_ENG, default=1))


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


def test_a_shortened_result_never_replaces_the_file(clip, monkeypatch):
    digest = _digest(clip)
    monkeypatch.setattr(audio_tracks.media_length, "cut_short", lambda *a, **k: "came out short")

    with pytest.raises(TrackChangeError, match="came out short"):
        _apply(clip, TrackChange(expect=_JPN_ENG, default=1))

    _assert_untouched(clip, digest)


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


def test_a_read_only_folder_is_refused_before_any_work(clip, monkeypatch):
    digest = _digest(clip)
    monkeypatch.setattr(audio_tracks, "unwritable_folder", lambda path: "Cannot write to it")

    with pytest.raises(TrackChangeError, match="Cannot write"):
        _apply(clip, TrackChange(expect=_JPN_ENG, default=1))

    _assert_untouched(clip, digest)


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


@pytest.mark.parametrize(("ext", "track"), [(".mov", "mebx"), (".mp4", "mebx"), (".m4v", "gpmd")])
def test_a_data_track_that_would_be_lost_refuses_the_file(tmp_path, monkeypatch, ext, track):
    path = _camera_file(tmp_path / f"in{ext}", track)

    _refused(path, _RELABEL, rf"data stream \d+ \({track}\).*\{ext}", monkeypatch)


@pytest.mark.parametrize(
    ("ext", "track"),
    [(".mov", "tmcd"), (".mp4", "tmcd"), (".m4v", "tmcd"), (".mov", "gpmd"), (".mp4", "gpmd")],
)
def test_data_tracks_the_container_holds_survive(tmp_path, ext, track):
    path = _camera_file(tmp_path / f"in{ext}", track)

    _apply(path, _RELABEL)

    assert _data_tags(path) == [track]
    assert _languages(path) == ["kor"]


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


@pytest.mark.parametrize("ext", ["mp4", "mov", "m4v"])
def test_mp4_family_keeps_the_tags_ffmpeg_drops(tmp_path, ext):
    path = _tagged(tmp_path, ext)

    _apply(path, TrackChange(expect=_UNTAGGED_ENG, default=1))

    tags = MP4(path).tags
    assert {key: list(tags[key]) for key in _ATOMS} == _ATOMS
    assert [t.language for t in probe_tracks(str(path))] == ["eng", ""]
    assert _format_tags(path)["title"] == "Source title"
    assert len(_chapters(path)) == 2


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


@pytest.mark.parametrize("faststart", [True, False])
@pytest.mark.parametrize("ext", ["mp4", "mov", "m4v"])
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


def test_a_metadata_box_that_would_go_missing_refuses_the_file(tmp_path, monkeypatch):
    path = _simple(tmp_path, "mp4")
    _add_udta(path, _box(b"XMP_", _XMP))
    digest = _digest(path)
    monkeypatch.setattr(audio_tracks.mp4_boxes, "restore_metadata", lambda src, out: None)

    with pytest.raises(TrackChangeError, match="XMP_"):
        _apply(path, TrackChange(expect=_UNTAGGED_ENG, default=1))

    assert _digest(path) == digest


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
