import hashlib
import json
import shutil
import subprocess
from array import array

import pytest

from app.services import audio_toolbox, compressor, toolbox
from app.services.audio_repair import lost_to_format_change
from app.services.compress_audio import AudioOptions
from tests.audio_samples import ffmpeg, needs_ffmpeg

RATE = 48000
LENGTH = 12.0
LOUD_AT = 9.0
# Seconds of audio to ruin: a long hole, one too short for aresample's defaults, and the end.
DAMAGE = ((3.0, 4.0), (6.3, 6.36), (11.0, 13.0))
SOUND = f"aevalsrc='(0.1+0.7*gte(t,{LOUD_AT}))*sin(2*PI*440*t)':d={LENGTH}:s={RATE}"
PICTURE = f"testsrc=s=128x72:r=25:d={LENGTH}"
H264 = ["-c:v", "libx264", "-preset", "ultrafast", "-g", "25"]


def _can_repair() -> bool:
    if shutil.which("ffmpeg") is None:
        return False
    cmd = ["ffmpeg", "-h", "full"]
    options = subprocess.run(cmd, capture_output=True, text=True, check=True)
    return "-drop_changed" in options.stdout


needs_repair = pytest.mark.skipif(not _can_repair(), reason="ffmpeg has no -drop_changed")


@pytest.fixture(autouse=True)
def _private_db(fs_db, monkeypatch):
    for module in (audio_toolbox, toolbox):
        monkeypatch.setattr(module, "SessionLocal", fs_db)


def _probe(path, *args) -> dict:
    cmd = ["ffprobe", "-v", "error", "-of", "json", *args, str(path)]
    return json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)


def _damage(path, head: int, track: int = 0) -> str:
    """Fill the packets of audio `track` inside DAMAGE with garbage, past each one's first `head`
    bytes: a packet of zeros is valid silence to some decoders."""
    data = bytearray(path.read_bytes())
    for packet in _probe(path, "-select_streams", f"a:{track}", "-show_packets")["packets"]:
        if any(start <= float(packet["pts_time"]) < end for start, end in DAMAGE):
            first = int(packet["pos"]) + head
            last = int(packet["pos"]) + int(packet["size"])
            data[first:last] = hashlib.shake_256(b"%d" % first).digest(last - first)
    path.write_bytes(data)
    return str(path)


def _audio(path, ext: str, codec: list[str], head: int = 0) -> str:
    file = path / f"take{ext}"
    ffmpeg("-f", "lavfi", "-i", SOUND, *codec, file)
    return _damage(file, head)


def _video(path, ext: str, codec: list[str], tracks: int = 1, head: int = 0) -> str:
    file = path / f"clip{ext}"
    inputs = ["-f", "lavfi", "-i", PICTURE, "-f", "lavfi", "-i", SOUND]
    maps = ["-map", "0:v", *["-map", "1:a"] * tracks]
    ffmpeg(*inputs, *maps, *codec, file)
    for track in range(tracks):
        _damage(file, head, track)
    return str(file)


def _decode(path, track: int = 0) -> tuple[array, str]:
    out = ["-map", f"0:a:{track}", "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-"]
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", str(path), *out]
    done = subprocess.run(cmd, capture_output=True, check=True)
    return array("h", done.stdout), done.stderr.decode()


def _loud_at(samples: array) -> float:
    after_the_holes = int((DAMAGE[1][1] + 0.2) * RATE)
    loud = (i for i in range(after_the_holes, len(samples)) if abs(samples[i]) > 14000)
    return next(loud) / RATE


def _assert_repaired(
    path, *, track: int = 0, cut: float = 0, lasts=DAMAGE[-1][0], slack=0.06, silent=True
) -> None:
    """`cut` is what a trim took off the start, `lasts` the least the sound must run to. `silent`
    is off for the decoders that turn some garbage into sound without reporting it."""
    samples, errors = _decode(path, track)
    assert errors == ""
    assert lasts - cut - 0.15 < len(samples) / RATE < LENGTH - cut + 0.15
    assert _loud_at(samples) == pytest.approx(LOUD_AT - cut, abs=slack)
    if silent:
        hole = int((DAMAGE[0][0] + 0.5 - cut) * RATE)
        assert max(map(abs, samples[hole : hole + RATE // 10])) < 200


def _streams(path, kind: str) -> list[dict]:
    return _probe(path, "-select_streams", kind, "-show_streams")["streams"]


def _compress(path: str, **audio) -> str:
    ok, error, final, _ = compressor._compress_one(
        path,
        "h264",
        35,
        "fast",
        1,
        keep_original=False,
        encoder="libx264",
        audio=AudioOptions(repair=True, **audio),
    )
    assert ok, error
    return final


AAC = [*H264, "-c:a", "aac", "-b:a", "96k"]


@pytest.mark.media
@needs_ffmpeg
def test_the_damage_the_other_tests_repair_is_real(tmp_path):
    samples, errors = _decode(_video(tmp_path, ".mp4", AAC))
    assert errors
    assert len(samples) / RATE < LENGTH - 0.5


@pytest.mark.media
@needs_repair
@pytest.mark.parametrize("mode", ["auto", "copy", "reencode"])
def test_compress_repairs_a_track_it_would_otherwise_copy(tmp_path, mode):
    final = _compress(_video(tmp_path, ".mp4", AAC), mode=mode)
    _assert_repaired(final)
    assert int(_streams(final, "a")[0]["bit_rate"]) < 110_000


@pytest.mark.media
@needs_repair
def test_compress_repairs_every_track_and_never_raises_an_unstated_bitrate(tmp_path):
    source = _video(tmp_path, ".mkv", AAC, tracks=2, head=8)
    assert "bit_rate" not in _streams(source, "a")[0]
    final = _compress(source)
    assert len(_streams(final, "a")) == 2
    for track in (0, 1):
        _assert_repaired(final, track=track)
        packets = _probe(final, "-select_streams", f"a:{track}", "-show_packets")["packets"]
        assert sum(int(p["size"]) for p in packets) * 8 / LENGTH < 110_000


@pytest.mark.media
@needs_repair
@pytest.mark.parametrize("stereo", [False, True])
def test_compress_repairs_surround_folded_or_not(tmp_path, stereo):
    codec = [*H264, "-af", "pan=5.1|c0=c0|c1=c0|c2=c0|c3=c0|c4=c0|c5=c0", "-c:a", "ac3"]
    final = _compress(_video(tmp_path, ".mkv", codec, head=16), stereo=stereo)
    assert _streams(final, "a")[0]["channels"] == (2 if stereo else 6)
    # The AC-3 decoder covers a bad packet with the sound before it.
    _assert_repaired(final, silent=False)


@pytest.mark.media
@needs_repair
def test_compress_repairs_tracks_while_combining_them(tmp_path):
    final = _compress(_video(tmp_path, ".mp4", AAC, tracks=2), combine=True)
    assert len(_streams(final, "a")) == 1
    _assert_repaired(final, lasts=LENGTH)


def _toolbox(path: str, **fixes) -> tuple[bool, str | None, str | None, bool]:
    return toolbox._toolbox_fix_one(path, {**fixes, "repair_audio": True}, 1, keep_original=False)


def _picture_packets(path) -> list[str]:
    cmd = ["-select_streams", "v", "-show_packets", "-show_data_hash", "md5"]
    return [p["data_hash"] for p in _probe(path, *cmd)["packets"]]


@pytest.mark.media
@needs_repair
@pytest.mark.parametrize(
    "ext, codec, head, written",
    [
        (".mp4", AAC, 0, "aac"),
        (".mkv", AAC, 8, "aac"),
        (".webm", ["-c:v", "libvpx", "-b:v", "200k", "-c:a", "libvorbis"], 8, "opus"),
    ],
)
def test_toolbox_repairs_audio_and_copies_the_picture(tmp_path, ext, codec, head, written):
    path = _video(tmp_path, ext, codec, head=head)
    picture = _picture_packets(path)
    ok, error, final, _ = _toolbox(path)
    assert ok, error
    assert final == path
    assert _picture_packets(path) == picture
    assert _streams(path, "a")[0]["codec_name"] == written
    _assert_repaired(path, silent=ext != ".webm")


@pytest.mark.media
@needs_repair
def test_toolbox_repairs_with_a_trim_channel_fix_and_volume_together(tmp_path):
    path = _video(tmp_path, ".mp4", AAC)
    ok, error, final, _ = _toolbox(path, trim_start=2.0, audio_channel="left", normalize=True)
    assert ok, error
    samples, errors = _decode(final)
    assert errors == ""
    assert len(samples) / RATE > DAMAGE[-1][0] - 2 - 0.15


@pytest.mark.media
@needs_repair
@pytest.mark.parametrize("offset", [300, -300])
def test_toolbox_repairs_and_keeps_the_sync_offset(tmp_path, offset):
    ok, error, final, _ = _toolbox(_video(tmp_path, ".mkv", AAC, head=8), sync_offset_ms=offset)
    assert ok, error
    samples, errors = _decode(final)
    assert errors == ""
    first = min(
        float(p["pts_time"]) for p in _probe(final, "-select_streams", "a", *PTS)["packets"]
    )
    picture = min(
        float(p["pts_time"]) for p in _probe(final, "-select_streams", "v", *PTS)["packets"]
    )
    heard = first - picture + _loud_at(samples)
    assert heard == pytest.approx(LOUD_AT + offset / 1000, abs=0.06)


PTS = ("-show_entries", "packet=pts_time")


@pytest.mark.media
@needs_repair
def test_a_track_that_changes_format_partway_is_refused_untouched(tmp_path):
    parts = []
    for name, layout in (("a", "5.1"), ("b", "stereo")):
        part = tmp_path / f"{name}.ts"
        sound = f"anoisesrc=d=3:r={RATE}:a=0.1,aformat=channel_layouts={layout}"
        picture = "testsrc=s=128x72:r=25:d=3"
        inputs = ["-f", "lavfi", "-i", picture, "-f", "lavfi", "-i", sound]
        ffmpeg(*inputs, *H264, "-c:a", "ac3", part)
        parts.append(part.read_bytes())
    path = tmp_path / "clip.ts"
    path.write_bytes(b"".join(parts))
    before = path.read_bytes()

    ok, error, _, _ = _toolbox(str(path))

    assert not ok
    assert "changes format" in error
    assert path.read_bytes() == before


@pytest.mark.media
@needs_repair
@pytest.mark.parametrize(
    "ext, codec, head, lasts, trim",
    [
        (".m4a", ["-c:a", "aac"], 0, LENGTH, 0),
        (".m4a", ["-c:a", "alac"], 0, LENGTH, 2.0),
        (".mp3", ["-c:a", "libmp3lame"], 4, LENGTH, 0),
        # ffmpeg never reports the ruined end of these two.
        (".flac", ["-c:a", "flac"], 16, DAMAGE[-1][0], 2.0),
        (".wma", ["-c:a", "wmav2"], 0, DAMAGE[-1][0], 0),
    ],
)
def test_audio_toolbox_repairs_and_keeps_the_codec(tmp_path, ext, codec, head, lasts, trim):
    path = _audio(tmp_path, ext, codec, head)
    assert len(_decode(path)[0]) / RATE < LENGTH - 1
    written = _streams(path, "a")[0]["codec_name"]
    fixes = {"repair_audio": True, "trim_start": trim}
    ok, error = audio_toolbox._toolbox_fix_one(path, fixes, False, 1)
    assert ok, error
    assert _streams(path, "a")[0]["codec_name"] == written
    _assert_repaired(path, cut=trim, lasts=lasts, slack=0.11, silent=ext != ".mp3")


@pytest.mark.media
@needs_ffmpeg
@pytest.mark.parametrize("ext, codec", [(".wav", "pcm_s16le"), (".mp2", "mp2")])
def test_audio_toolbox_refuses_formats_whose_damage_cannot_be_found(tmp_path, ext, codec):
    path = tmp_path / f"take{ext}"
    ffmpeg("-f", "lavfi", "-i", SOUND, "-c:a", codec, path)
    before = path.read_bytes()
    ok, error = audio_toolbox._toolbox_fix_one(str(path), {"repair_audio": True}, False, 1)
    assert not ok
    assert "cannot be repaired" in error
    assert path.read_bytes() == before


def test_loudness_the_second_pass_would_reject_is_not_used():
    measured = {
        "input_i": "2.4",
        "input_tp": "3.0",
        "input_lra": "0.0",
        "input_thresh": "-8.0",
        "target_offset": "0.0",
    }
    assert audio_toolbox._parse_loudnorm_json(json.dumps(measured)) is None
    measured["input_i"] = "-inf"
    assert audio_toolbox._parse_loudnorm_json(json.dumps(measured)) is None
    measured["input_i"] = "-20.0"
    assert audio_toolbox._parse_loudnorm_json(json.dumps(measured)) == measured


@pytest.mark.parametrize("dropped, bad, kept", [(0, 0, True), (2, 5, True), (40, 5, False)])
def test_more_drops_than_bad_packets_means_a_real_format_change(tmp_path, dropped, bad, kept):
    log = tmp_path / "ffmpeg.log"
    lines = ["[aist#0:1/aac @ 0x5] Error submitting packet to decoder"] * bad
    log.write_text("\n".join([*lines, f"Total changed input frames dropped : {dropped}", ""]))
    assert (lost_to_format_change(str(log)) is None) is kept


@pytest.mark.media
@needs_repair
def test_copy_video_repairs_the_audio_and_leaves_the_picture_alone(tmp_path):
    source = _video(tmp_path, ".mp4", AAC)
    before = _picture_packets(source)
    ok, error, final, gpu_failed = compressor._compress_one(
        source, "copy", 28, "medium", 1, keep_original=False, audio=AudioOptions(repair=True)
    )
    assert ok, error
    assert not gpu_failed
    assert _picture_packets(final) == before
    _assert_repaired(final)


def test_copy_video_builds_no_video_encode():
    cmd = compressor._build_compress_cmd("in.mkv", "out.mkv", "copy", 28, "medium", encoder="copy")
    assert cmd[cmd.index("-c") + 1] == "copy"
    assert not [a for a in cmd if a.startswith(("-c:v", "-filter:v", "-tag:v", "-hwaccel"))]


def test_copy_everything_is_refused(client):
    body = {"file_ids": [1], "codec": "copy", "audio_mode": "copy"}
    answer = client.post("/api/compress/start", json=body)
    assert answer.status_code == 422
    assert answer.json()["detail"] == "Nothing to do: video and audio are both set to copy"
