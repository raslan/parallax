import hashlib
import json
import os
import subprocess

import pytest

from app.services import audio_tracks
from app.services.audio_mix import normalize_language
from app.services.audio_tracks import (
    Track,
    TrackChange,
    TrackChangeError,
    apply_change,
    probe_tracks,
    validate_change,
)
from app.services.common import clear_cancel, request_cancel

_JOB = 4815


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

    _apply(clip, TrackChange(expect=("jpn", "eng"), default=1))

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

    _apply(clip, TrackChange(expect=("jpn", "eng"), remove=frozenset({1})))

    assert _others(clip) == before and _chapters(clip) == chapters
    assert _codecs(clip) == ["aac"]
    assert _probe(clip)["format"]["tags"]["title"] == "Source title"


def test_removing_the_default_makes_the_first_remaining_default(clip):
    _apply(clip, TrackChange(expect=("jpn", "eng"), remove=frozenset({1})))

    assert _languages(clip) == ["jpn"]
    assert _defaults(clip) == [1]


def test_set_language_writes_the_tag_without_reencoding(clip):
    before = [(s["codec_name"], s["nb_read_packets"]) for s in _audio(clip)]

    _apply(clip, TrackChange(expect=("jpn", "eng"), languages={0: "kor"}))

    assert _languages(clip) == ["kor", "eng"]
    assert [(s["codec_name"], s["nb_read_packets"]) for s in _audio(clip)] == before
    assert _defaults(clip) == [0, 1]


def test_a_language_change_does_not_hand_out_a_default(tmp_path):
    path = _simple(tmp_path, "mkv", "-disposition:a:0", "0")
    assert _defaults(path) == [0, 0]

    _apply(path, TrackChange(expect=("", "eng"), languages={0: "jpn"}))

    assert _defaults(path) == [0, 0]
    assert [s["disposition"]["default"] for s in _probe(path)["streams"]] == [0, 0, 0, 0]


@pytest.mark.parametrize("ext", ["mkv", "mp4", "mov", "m4v", "webm"])
def test_an_untagged_track_still_reads_as_untagged_after_a_change(tmp_path, ext):
    path = _simple(tmp_path, ext)
    before, chapters = _others(path), _chapters(path)

    notes = _apply(path, TrackChange(expect=("", "eng"), default=1))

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

    _apply(path, TrackChange(expect=("", "eng"), default=1))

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

    _apply(path, TrackChange(expect=("", "eng"), remove=frozenset({0})))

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
        (TrackChange(expect=("eng", "jpn")), "tracks changed"),
        (TrackChange(expect=("jpn",)), "tracks changed"),
        (TrackChange(expect=("jpn", "eng"), remove=frozenset({0, 1})), "at least one"),
        (TrackChange(expect=("jpn", "eng"), remove=frozenset({5})), "no track"),
        (TrackChange(expect=("jpn", "eng"), default=2), "no track"),
        (TrackChange(expect=("jpn", "eng"), languages={-1: "kor"}), "no track"),
        (TrackChange(expect=("jpn", "eng"), remove=frozenset({0}), default=0), "removed"),
        (TrackChange(expect=("jpn", "eng"), languages={0: "english"}), "language code"),
        (TrackChange(expect=("jpn", "eng"), combine=(0, 1)), "not supported"),
        (TrackChange(expect=("jpn", "eng"), default="master"), "not supported"),
        (TrackChange(expect=("jpn", "eng")), "nothing to change"),
        (TrackChange(expect=("jpn", "eng"), default=0), "nothing to change"),
        (TrackChange(expect=("jpn", "eng"), languages={1: "eng"}), "nothing to change"),
    ],
)
def test_invalid_changes_are_refused(tracks, change, message):
    with pytest.raises(TrackChangeError, match=message):
        validate_change(tracks, change)


@pytest.mark.parametrize(
    "change",
    [
        TrackChange(expect=("jpn", "eng"), default=1),
        TrackChange(expect=("jpn", "eng"), remove=frozenset({1})),
        TrackChange(expect=("jpn", "eng"), languages={1: "und"}),
    ],
)
def test_real_changes_are_accepted(tracks, change):
    validate_change(tracks, change)


def test_choosing_the_first_track_clears_a_second_default():
    both = [_track(0, "jpn", default=True), _track(1, "eng", default=True)]

    validate_change(both, TrackChange(expect=("jpn", "eng"), default=0))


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
        _apply(path, TrackChange(expect=("", ""), default=1))

    _assert_untouched(path, digest)


def test_an_unreadable_file_is_refused(tmp_path):
    path = tmp_path / "broken.mkv"
    path.write_bytes(b"not a video")

    with pytest.raises(TrackChangeError, match="could not be read"):
        _apply(path, TrackChange(expect=("jpn", "eng"), default=1))


def test_failed_ffmpeg_leaves_the_file_and_no_temp(clip, monkeypatch):
    digest = _digest(clip)
    monkeypatch.setattr(
        audio_tracks,
        "_command",
        lambda path, tmp, *a: ["sh", "-c", 'echo junk > "$0"; echo boom >&2; exit 1', tmp],
    )

    with pytest.raises(TrackChangeError, match="boom"):
        _apply(clip, TrackChange(expect=("jpn", "eng"), default=1))

    _assert_untouched(clip, digest)


def test_a_shortened_result_never_replaces_the_file(clip, monkeypatch):
    digest = _digest(clip)
    monkeypatch.setattr(audio_tracks.media_length, "cut_short", lambda *a, **k: "came out short")

    with pytest.raises(TrackChangeError, match="came out short"):
        _apply(clip, TrackChange(expect=("jpn", "eng"), default=1))

    _assert_untouched(clip, digest)


def test_a_tag_the_container_did_not_take_leaves_the_file(clip, monkeypatch):
    digest = _digest(clip)
    real = audio_tracks._command
    monkeypatch.setattr(
        audio_tracks,
        "_command",
        lambda path, tmp, streams, result, plan, change: real(
            path, tmp, streams, result, plan, TrackChange(expect=change.expect)
        ),
    )

    with pytest.raises(TrackChangeError, match="expected audio tracks"):
        _apply(clip, TrackChange(expect=("jpn", "eng"), languages={0: "kor"}))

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
                TrackChange(expect=("jpn", "eng"), default=1),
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
        _apply(clip, TrackChange(expect=("jpn", "eng"), default=1))

    _assert_untouched(clip, digest)


def test_mtime_is_kept(clip):
    os.utime(clip, (1_600_000_000, 1_600_000_000))

    _apply(clip, TrackChange(expect=("jpn", "eng"), default=1))

    assert os.stat(clip).st_mtime == 1_600_000_000
    assert [p.name for p in clip.parent.iterdir()] == [clip.name]
