import json
import os
import subprocess
from itertools import pairwise

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.services import splice as sp
from app.services import splice_probe


@pytest.fixture(autouse=True)
def sessions(tmp_path_factory, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('records') / 'r.db'}")
    Base.metadata.create_all(engine)
    monkeypatch.setattr("app.services.splice.SessionLocal", sessionmaker(bind=engine))
    yield
    engine.dispose()


def _clip(path, tracks=(("jpn", 440), ("eng", 880)), default=None):
    """One-second clip with one AAC tone per `(language, hz)` track."""
    args = ["ffmpeg", "-y", "-f", "lavfi", "-i", "testsrc=duration=1:size=320x240:rate=25"]
    for _, hz in tracks:
        args += ["-f", "lavfi", "-i", f"sine=duration=1:frequency={hz}:sample_rate=48000"]
    args += ["-map", "0:v"]
    for i, (language, _) in enumerate(tracks):
        args += ["-map", f"{i + 1}:a", f"-metadata:s:a:{i}", f"language={language}"]
        if default is not None:
            args += [f"-disposition:a:{i}", "default" if i == default else "0"]
    args += ["-c:v", "libx264", "-pix_fmt", "yuv420p"]
    if tracks:
        args += ["-c:a", "aac", "-shortest"]
    subprocess.run([*args, str(path)], check=True, capture_output=True)


def _probe(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-of", "json", "-show_streams", str(path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return json.loads(out)["streams"]


def _tone(path):
    """Zero crossings per second of the first audio track, halved: the tone's frequency."""
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:a:0", "-ac", "1", "-f", "s16le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    samples = memoryview(raw).cast("h")
    crossings = sum((a < 0) != (b < 0) for a, b in pairwise(samples))
    return crossings / 2 / (len(samples) / 48000)


def _video_packets(path):
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:v:0", "-c", "copy", "-f", "md5", "-"],
        check=True,
        capture_output=True,
    ).stdout


def _streams(*audio):
    video = {"codec_type": "video", "codec_name": "h264", "width": 320, "height": 240}
    return {"streams": [video, *audio], "format": {"duration": "1.0"}}


def _audio(codec="aac", language=None, default=0, title=None):
    tags = {k: v for k, v in (("language", language), ("title", title)) if v}
    return {
        "codec_type": "audio",
        "codec_name": codec,
        "channels": 2,
        "sample_rate": "48000",
        "tags": tags,
        "disposition": {"default": default},
    }


def test_the_default_flagged_track_is_preselected():
    facts = splice_probe.parse_probe(
        "x", _streams(_audio("aac", "jpn"), _audio("opus", "eng", default=1))
    )
    assert (facts.audio_ordinal, facts.acodec) == (1, "opus")


def test_without_a_default_flag_the_first_track_is_preselected():
    facts = splice_probe.parse_probe("x", _streams(_audio("aac", "jpn"), _audio("opus", "eng")))
    assert (facts.audio_ordinal, facts.acodec) == (0, "aac")


def test_a_pick_overrides_the_default_and_is_what_gets_compared():
    data = _streams(_audio("aac", "jpn", default=1), _audio("opus", "eng"))
    ref, other = splice_probe.parse_probe("a", data), splice_probe.parse_probe("b", data, 1)
    assert other.audio_ordinal == 1
    assert sp.mismatch_reasons(ref, other) == ["audio codec opus ≠ aac"]


def test_the_tracks_are_listed_for_the_page():
    facts = splice_probe.parse_probe(
        "x", _streams(_audio("aac", "und"), _audio("opus", "deu", title="Dub"))
    )
    assert facts.audio_tracks == (
        {
            "ordinal": 0,
            "language": None,
            "title": None,
            "default": False,
            "codec": "aac",
            "channels": 2,
        },
        {
            "ordinal": 1,
            "language": "ger",
            "title": "Dub",
            "default": False,
            "codec": "opus",
            "channels": 2,
        },
    )


def test_a_pick_the_file_does_not_have_is_refused():
    with pytest.raises(splice_probe.ProbeError, match="no audio track 3"):
        splice_probe.parse_probe("/m/x.mkv", _streams(_audio()), 2)


def test_a_file_without_audio_has_no_pick_and_ignores_one():
    facts = splice_probe.parse_probe("x", _streams(), 1)
    assert (facts.audio_ordinal, facts.has_audio, facts.audio_tracks) == (None, False, ())


def _settings(picks, verdict="copy", reencode=None):
    return {
        "output_name": "joined",
        "chapters": False,
        "verdict": verdict,
        "reencode": reencode,
        "reference_index": 0,
        "audio_tracks": picks,
    }


def _merge(tmp_path, names, settings, cancel=lambda: False):
    paths = [str(tmp_path / n) for n in names]
    return sp.perform_merge(list(range(1, len(paths) + 1)), paths, settings, lambda f: None, cancel)


@pytest.mark.media
def test_a_copy_merge_takes_the_picked_track_of_each_file(tmp_path):
    # The same two languages, in the opposite order.
    _clip(tmp_path / "a.mkv", (("jpn", 440), ("eng", 880)))
    _clip(tmp_path / "b.mkv", (("eng", 880), ("jpn", 440)))
    out = _merge(tmp_path, ["a.mkv", "b.mkv"], _settings({"1": 1, "2": 0}))
    assert abs(_tone(out) - 880) < 20
    assert [s["codec_type"] for s in _probe(out)] == ["video", "audio"]
    assert not [p for p in os.listdir(tmp_path) if p.startswith(".compressing")]


@pytest.mark.media
def test_picking_a_later_track_leaves_the_video_packets_as_they_were(tmp_path):
    _clip(tmp_path / "a.mkv")
    _clip(tmp_path / "b.mkv")
    listing = tmp_path / "list.txt"
    listing.write_text(sp.build_concat_list([str(tmp_path / n) for n in ("a.mkv", "b.mkv")]))
    plain = tmp_path / "plain.mkv"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(listing)]
        + ["-map", "0:v:0", "-c", "copy", str(plain)],
        check=True,
    )
    listing.unlink()
    expected = _video_packets(plain)
    plain.unlink()
    out = _merge(tmp_path, ["a.mkv", "b.mkv"], _settings({"1": 1, "2": 1}))
    assert _video_packets(out) == expected


@pytest.mark.media
def test_a_failed_merge_leaves_no_temp_tracks(tmp_path, monkeypatch):
    _clip(tmp_path / "a.mkv")
    _clip(tmp_path / "b.mkv")
    monkeypatch.setattr(sp, "duration_ok", lambda *a: False)
    with pytest.raises(RuntimeError, match="verification"):
        _merge(tmp_path, ["a.mkv", "b.mkv"], _settings({"1": 1, "2": 1}))
    assert sorted(os.listdir(tmp_path)) == ["a.mkv", "b.mkv"]


@pytest.mark.media
def test_a_cancel_while_preparing_tracks_leaves_no_temp(tmp_path):
    _clip(tmp_path / "a.mkv")
    _clip(tmp_path / "b.mkv")
    with pytest.raises(sp.SpliceCancelled):
        _merge(tmp_path, ["a.mkv", "b.mkv"], _settings({"1": 1, "2": 1}), cancel=lambda: True)
    assert sorted(os.listdir(tmp_path)) == ["a.mkv", "b.mkv"]


def test_a_reencode_maps_the_picked_track():
    data = _streams(_audio("aac", "jpn"), _audio("opus", "eng"))
    facts = [splice_probe.parse_probe("a.mkv", data, 1), splice_probe.parse_probe("b.mkv", data, 0)]
    cmd = sp.build_reencode_cmd(
        facts, facts[0], "o.mkv", "h264", 23, "fast", None, None, encoder="libx264"
    )
    graph = cmd[cmd.index("-filter_complex") + 1]
    assert "[0:a:1]aresample" in graph and "[1:a:0]aresample" in graph


def _seconds_of_sound(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:a:0", "-ac", "1", "-f", "s16le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return len(raw) / 2 / 48000


def _reorder(path, *maps):
    source = path.with_name("source.mkv")
    path.rename(source)
    args = ["ffmpeg", "-v", "error", "-i", str(source)]
    for spec in maps:
        args += ["-map", spec]
    subprocess.run([*args, "-c", "copy", str(path)], check=True)
    source.unlink()


@pytest.mark.media
def test_files_whose_streams_are_ordered_differently_keep_their_sound(tmp_path):
    _clip(tmp_path / "a.mkv")
    _clip(tmp_path / "b.mkv")
    _reorder(tmp_path / "b.mkv", "0:a:0", "0:v", "0:a:1")
    out = _merge(tmp_path, ["a.mkv", "b.mkv"], _settings({"1": 0, "2": 0}))
    assert _seconds_of_sound(out) > 1.8
    assert abs(_tone(out) - 440) < 20


def _with_a_long_unpicked_track(path):
    args = ["ffmpeg", "-y", "-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=25"]
    args += ["-f", "lavfi", "-i", "sine=duration=9:frequency=440:sample_rate=48000"]
    args += ["-f", "lavfi", "-i", "sine=duration=2:frequency=880:sample_rate=48000"]
    args += ["-map", "0:v", "-map", "1:a", "-map", "2:a", "-c:v", "libx264", "-pix_fmt", "yuv420p"]
    subprocess.run([*args, "-c:a", "aac", str(path)], check=True, capture_output=True)


@pytest.mark.media
@pytest.mark.parametrize("verdict", ["copy", "reencode"])
def test_a_longer_track_that_is_left_out_does_not_stretch_the_merge(tmp_path, verdict):
    _with_a_long_unpicked_track(tmp_path / "a.mkv")
    _with_a_long_unpicked_track(tmp_path / "b.mkv")
    settings = _settings({"1": 1, "2": 1}, verdict)
    if verdict == "reencode":
        settings["reencode"] = {"codec": "h264", "crf": 30, "speed": "fast"}
        settings["force_cpu"] = True
    settings["chapters"] = True
    out = _merge(tmp_path, ["a.mkv", "b.mkv"], settings)
    chapters = json.loads(
        subprocess.run(
            ["ffprobe", "-v", "error", "-of", "json", "-show_chapters", out],
            check=True,
            capture_output=True,
            text=True,
        ).stdout
    )["chapters"]
    assert abs(float(chapters[1]["start_time"]) - 2) < 0.3
    assert splice_probe.probe_facts(out).duration < 4.5
