import json
import subprocess

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.services import splice as sp
from app.services import splice_subtitles as subs
from app.services.splice_probe import probe_facts
from app.services.srt_io import Cue


@pytest.fixture(autouse=True)
def sessions(tmp_path_factory, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('records') / 'r.db'}")
    Base.metadata.create_all(engine)
    monkeypatch.setattr("app.services.splice.SessionLocal", sessionmaker(bind=engine))
    yield
    engine.dispose()


def _sub(ordinal=0, codec="subrip", language="eng", title=""):
    return subs.SubtitleStream(ordinal, codec, language, title)


def test_each_files_cues_are_shifted_by_what_came_before_it():
    parts = [([Cue(0.5, 1.0, "one")], 2.0), ([Cue(0.5, 1.0, "two")], 2.0)]
    assert subs.join_cues(parts) == [Cue(0.5, 1.0, "one"), Cue(2.5, 3.0, "two")]


def test_a_file_without_the_language_leaves_its_stretch_empty():
    parts = [([], 3.0), ([Cue(0.0, 1.0, "late")], 2.0)]
    assert subs.join_cues(parts) == [Cue(3.0, 4.0, "late")]


def test_a_cue_never_runs_into_the_next_file():
    parts = [([Cue(1.0, 9.0, "long"), Cue(5.0, 6.0, "after the end")], 2.0)]
    assert subs.join_cues(parts) == [Cue(1.0, 2.0, "long")]


def test_styling_tags_are_dropped_and_italics_kept():
    text = '<font face="Arial" size="20">{\\an8}<i>Hello</i></font>'
    assert subs.plain_text(text) == "<i>Hello</i>"


def test_tracks_match_by_language_and_title_whatever_their_order():
    first = [_sub(0, language="eng", title="Signs"), _sub(1, language="eng")]
    second = [_sub(0, language="eng"), _sub(1, language="eng", title="Signs")]
    plan = subs.plan_subtitles([first, second], ".mkv")
    assert [(t.title, t.sources) for t in plan.tracks] == [("Signs", (0, 1)), ("", (1, 0))]


def test_a_language_only_some_files_have_is_still_joined():
    plan = subs.plan_subtitles([[_sub(language="jpn")], []], ".mkv")
    assert [(t.language, t.sources) for t in plan.tracks] == [("jpn", (0, None))]


@pytest.mark.parametrize(
    ("codec", "note"),
    [
        ("ass", "Subtitle styling will be lost"),
        ("hdmv_pgs_subtitle", "Picture subtitles are left out"),
    ],
)
def test_the_page_is_told_what_will_be_lost(codec, note):
    plan = subs.plan_subtitles([[_sub(codec=codec)], []], ".mkv")
    assert note in plan.notes


def test_picture_subtitles_are_not_planned():
    plan = subs.plan_subtitles([[_sub(codec="hdmv_pgs_subtitle")], []], ".mkv")
    assert plan.tracks == ()


def test_a_container_that_cannot_hold_them_says_so():
    plan = subs.plan_subtitles([[_sub()], []], ".avi")
    assert plan.tracks == ()
    assert plan.notes == ("Subtitles are left out: .avi cannot hold them",)


@pytest.mark.parametrize(
    ("ext", "codec"), [(".mkv", "srt"), (".mp4", "mov_text"), (".webm", "webvtt")]
)
def test_the_subtitle_codec_follows_the_container(ext, codec):
    track = subs.JoinedTrack("eng", "", (0,))
    cmd = sp.build_copy_cmd("l.txt", f"o{ext}", None, subtitles=[(track, "s.srt")])
    assert cmd[cmd.index("-c:s") + 1] == codec
    assert cmd.index("-c:s") > cmd.index("-c")


def test_without_subtitles_the_command_is_unchanged():
    assert sp.build_copy_cmd("l.txt", "o.mkv", None, subtitles=[]) == sp.build_copy_cmd(
        "l.txt", "o.mkv", None
    )


def _clip(path, subtitle: str | None, suffix="srt"):
    """A two-second clip, with `subtitle` (the text of a .srt or .ass file) muxed in."""
    args = ["ffmpeg", "-y", "-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=25"]
    args += ["-f", "lavfi", "-i", "sine=duration=2:frequency=440:sample_rate=48000"]
    if subtitle is not None:
        source = path.with_suffix(f".{suffix}")
        source.write_text(subtitle)
        args += ["-i", str(source), "-map", "0:v", "-map", "1:a", "-map", "2:s"]
        args += ["-c:s", suffix, "-metadata:s:s:0", "language=eng"]
    args += ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]
    subprocess.run([*args, str(path)], check=True, capture_output=True)
    if subtitle is not None:
        source.unlink()


def _srt(text):
    return f"1\n00:00:00,500 --> 00:00:01,500\n{text}\n"


def _merged_cues(path):
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:s:0", "-f", "srt", "-"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return [(round(c.start, 1), subs.plain_text(c.text)) for c in subs.parse_srt(out)]


def _merge(tmp_path, names, verdict="copy", **extra):
    paths = [str(tmp_path / n) for n in names]
    settings = {
        "output_name": "joined",
        "chapters": False,
        "verdict": verdict,
        "reencode": None,
        "reference_index": 0,
        "subtitles": True,
        **extra,
    }
    return sp.perform_merge([1, 2], paths, settings, lambda f: None, lambda: False)


@pytest.mark.media
def test_a_merge_joins_the_subtitles_with_their_times_shifted(tmp_path):
    _clip(tmp_path / "a.mkv", _srt("first"))
    _clip(tmp_path / "b.mkv", _srt("second"))
    out = _merge(tmp_path, ["a.mkv", "b.mkv"])
    cues = _merged_cues(out)
    assert [text for _, text in cues] == ["first", "second"]
    assert abs(cues[0][0] - 0.5) < 0.2
    assert abs(cues[1][0] - 2.5) < 0.3
    assert probe_facts(out).subtitles[0].language == "eng"
    assert sorted(p.name for p in tmp_path.iterdir() if p.is_file()) == ["joined.mkv"]


ASS = """[Script Info]
ScriptType: v4.00+

[V4+ Styles]
Format: Name, Fontname, Fontsize
Style: Default,Arial,20

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.50,0:00:01.00,Default,,0,0,0,,{\\an8}styled words
Dialogue: 0,0:00:01.00,0:00:01.50,Default,,0,0,0,,{\\p1}m 0 0 l 100 0 100 100{\\p0}
"""


@pytest.mark.media
def test_styled_subtitles_come_out_as_plain_words_without_drawings(tmp_path):
    _clip(tmp_path / "a.mkv", ASS, "ass")
    _clip(tmp_path / "b.mkv", None)
    cues = _merged_cues(_merge(tmp_path, ["a.mkv", "b.mkv"]))
    assert [text for _, text in cues] == ["styled words"]


def _as_mp4(source):
    out = source.with_suffix(".mp4")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(source), "-map", "0:v", "-map", "0:a", "-map", "0:s"]
        + ["-c", "copy", "-c:s", "mov_text", str(out)],
        check=True,
    )
    source.unlink()


@pytest.mark.media
def test_mp4_output_takes_the_joined_track(tmp_path):
    for name, words in (("a", "first"), ("b", "second")):
        _clip(tmp_path / f"{name}.mkv", _srt(words))
        _as_mp4(tmp_path / f"{name}.mkv")
    out = _merge(tmp_path, ["a.mp4", "b.mp4"])
    assert out.endswith(".mp4")
    streams = json.loads(
        subprocess.run(
            ["ffprobe", "-v", "error", "-of", "json", "-show_streams", out],
            check=True,
            capture_output=True,
            text=True,
        ).stdout
    )["streams"]
    assert [s["codec_name"] for s in streams if s["codec_type"] == "subtitle"] == ["mov_text"]


@pytest.mark.media
def test_the_switch_off_carries_no_subtitles(tmp_path):
    _clip(tmp_path / "a.mkv", _srt("first"))
    _clip(tmp_path / "b.mkv", _srt("second"))
    out = _merge(tmp_path, ["a.mkv", "b.mkv"], subtitles=False)
    assert probe_facts(out).subtitles == ()


def test_lines_that_share_a_moment_become_one_line_each_for_that_time():
    cues = [Cue(1.0, 3.0, "sign"), Cue(1.0, 2.0, "speech")]
    assert subs.one_at_a_time(cues) == [Cue(1.0, 2.0, "sign\nspeech"), Cue(2.0, 3.0, "sign")]


@pytest.mark.media
def test_an_mp4_merge_keeps_both_of_two_lines_that_start_together(tmp_path):
    # A re-encode into mp4 from Matroska, whose two lines are both whole.
    both = _srt("sign") + "\n2\n00:00:00,500 --> 00:00:01,500\nspeech\n"
    _clip(tmp_path / "a.mkv", _srt("seed"))
    _as_mp4(tmp_path / "a.mkv")
    _clip(tmp_path / "b.mkv", both)
    reencode = {"codec": "h264", "crf": 30, "speed": "fast"}
    out = _merge(tmp_path, ["a.mp4", "b.mkv"], "reencode", reencode=reencode, force_cpu=True)
    assert out.endswith(".mp4")
    text = " ".join(words for _, words in _merged_cues(out))
    assert "sign" in text and "speech" in text
    out_srt = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(out), "-map", "0:s:0", "-f", "srt", "-"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    assert all(c.end - c.start > 0.5 for c in subs.parse_srt(out_srt))
