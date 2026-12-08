"""A channel or normalize fix changes only what was picked: the file keeps its codec, sample
format, bit depth and sample rate. Real ffmpeg over generated noise, checked with ffprobe."""

import json
import subprocess
from array import array

import pytest

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.services import audio_scanner
from app.services import audio_toolbox as at
from tests.audio_samples import ffmpeg, needs_ffmpeg

pytestmark = needs_ffmpeg

# name -> (extension, sample rate, encoder arguments)
SOURCES = {
    **{
        f"wav-{codec}": (".wav", 96000, ["-c:a", codec])
        for codec in ("pcm_u8", "pcm_s16le", "pcm_s24le", "pcm_s32le", "pcm_f32le", "pcm_f64le")
    },
    "wav-alaw": (".wav", 8000, ["-c:a", "pcm_alaw"]),
    "wav-mulaw": (".wav", 8000, ["-c:a", "pcm_mulaw"]),
    "wav-adpcm-ms": (".wav", 22050, ["-c:a", "adpcm_ms"]),
    "wav-adpcm-ima": (".wav", 22050, ["-c:a", "adpcm_ima_wav"]),
    **{
        f"aiff-{codec}": (".aiff", 48000, ["-c:a", codec])
        for codec in ("pcm_s8", "pcm_s16be", "pcm_s24be", "pcm_s32be", "pcm_f32be", "pcm_f64be")
    },
    "aif-sowt": (".aif", 44100, ["-c:a", "pcm_s16le"]),
    "flac-16": (".flac", 44100, ["-c:a", "flac", "-sample_fmt", "s16"]),
    "flac-24": (".flac", 96000, ["-c:a", "flac", "-sample_fmt", "s32"]),
    "flac-32": (".flac", 48000, ["-c:a", "flac", "-sample_fmt", "s32", "-strict", "-2"]),
    "ogg-flac-16": (".oga", 44100, ["-c:a", "flac", "-sample_fmt", "s16"]),
    "alac-16": (".m4a", 44100, ["-c:a", "alac", "-sample_fmt", "s16p"]),
    "alac-24": (".m4a", 96000, ["-c:a", "alac", "-sample_fmt", "s32p"]),
    "aac": (".m4a", 22050, ["-c:a", "aac"]),
    "raw-aac": (".aac", 44100, ["-c:a", "aac"]),
    "mp3": (".mp3", 22050, ["-c:a", "libmp3lame"]),
    "wav-mp2": (".wav", 44100, ["-c:a", "mp2"]),
    "opus": (".opus", 48000, ["-c:a", "libopus"]),
    "vorbis": (".ogg", 44100, ["-c:a", "libvorbis"]),
    "wmav1": (".wma", 44100, ["-c:a", "wmav1"]),
    "wmav2": (".wma", 44100, ["-c:a", "wmav2"]),
}
KEPT = ("codec_name", "sample_fmt", "bits_per_raw_sample", "sample_rate")


@pytest.fixture(autouse=True)
def db(fs_db, monkeypatch):
    monkeypatch.setattr(at, "SessionLocal", fs_db)
    return fs_db


def _catalogue(db, path: str) -> None:
    """A row as a scan would leave it: the toolbox takes the bitrate from it."""
    probed = audio_scanner.probe_audio_metadata(path)
    with db() as session:
        lib = AudioLibrary(name=path, path=path.rsplit("/", 1)[0])
        session.add(lib)
        session.flush()
        session.add(
            AudioFile(
                library_id=lib.id,
                path=path,
                filename=path.rsplit("/", 1)[1],
                codec_name=probed["codec_name"],
                bitrate=probed["bitrate"],
                duration=probed["duration"],
            )
        )
        session.commit()


def _make(tmp_path, name: str) -> str:
    ext, rate, codec = SOURCES[name]
    path = str(tmp_path / f"take{ext}")
    noise = [f"anoisesrc=d=4:r={rate}:a={level}:s={seed}" for level, seed in ((0.3, 1), (0.1, 2))]
    inputs = [arg for source in noise for arg in ("-f", "lavfi", "-i", source)]
    # Quiet with one loud peak, so loudnorm cannot just turn it up and takes its dynamic mode,
    # the one that resamples.
    shape = "amerge,volume=0.1,aeval='val(ch)+0.9*lt(abs(t-1),0.002)':c=same"
    ffmpeg(*inputs, "-filter_complex", shape, *codec, path)
    return path


def _stream(path: str) -> dict:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_streams", "-of", "json", path],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(out.stdout)["streams"][0]


def _fix(path: str, fix: dict) -> None:
    ok, error = at._toolbox_fix_one(path, fix, False, 1)
    assert ok, error


def _assert_kept(path: str, before: dict, channels: int) -> None:
    after = _stream(path)
    assert {k: after.get(k) for k in KEPT} == {k: before.get(k) for k in KEPT}
    assert after["channels"] == channels


@pytest.mark.parametrize("fix, channels", [({"channel_op": "mono"}, 1), ({"normalize": True}, 2)])
@pytest.mark.parametrize("name", SOURCES)
def test_a_fix_keeps_the_format(db, tmp_path, name, fix, channels):
    path = _make(tmp_path, name)
    _catalogue(db, path)
    before = _stream(path)

    _fix(path, fix)

    _assert_kept(path, before, channels)


@pytest.mark.parametrize("op", at.CHANNEL_OPS)
@pytest.mark.parametrize("name", ["wav-pcm_s24le", "aiff-pcm_s24be", "flac-24", "alac-24"])
def test_every_channel_op_keeps_24_bit(db, tmp_path, name, op):
    path = _make(tmp_path, name)
    _catalogue(db, path)
    before = _stream(path)

    _fix(path, {"channel_op": op, "normalize": False})

    _assert_kept(path, before, 1 if op == "mono" else 2)
    # More than 16 bits really are in the samples, not only in the header.
    assert any(sample & 0xFFFF for sample in _samples(path))


def _samples(path: str) -> array:
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "s32le", "-c:a", "pcm_s32le", "-"],
        capture_output=True,
        check=True,
    )
    return array("i", out.stdout)


@pytest.mark.parametrize("op, channel", [("left_to_both", 0), ("right_to_both", 1)])
def test_copying_a_channel_is_exact(db, tmp_path, op, channel):
    path = _make(tmp_path, "wav-pcm_s32le")
    _catalogue(db, path)
    wanted = _samples(path)[channel::2]

    _fix(path, {"channel_op": op})

    after = _samples(path)
    assert after[0::2] == wanted
    assert after[1::2] == wanted


def _unchanged_after_refusal(path: str, fix: dict) -> str:
    with open(path, "rb") as fh:
        before = fh.read()
    ok, error = at._toolbox_fix_one(path, fix, False, 1)
    assert not ok
    with open(path, "rb") as fh:
        assert fh.read() == before
    return error


@pytest.mark.parametrize(
    "stream, named",
    [
        ({"codec_name": "wmapro"}, "wmapro"),
        ({"codec_name": "wmalossless"}, "wmalossless"),
        ({"codec_name": "alac", "sample_fmt": "s32p", "bits_per_raw_sample": "32"}, "32-bit"),
    ],
)
def test_audio_that_cannot_be_written_back_is_left_alone(tmp_path, monkeypatch, stream, named):
    # ffmpeg cannot make these either, so the probe is faked over a real file.
    path = _make(tmp_path, "wmav2")
    probed = {"streams": [{"sample_rate": "44100", **stream}]}
    monkeypatch.setattr(audio_scanner, "probe_audio", lambda p: probed)

    assert named in _unchanged_after_refusal(path, {"channel_op": "mono"})


def test_a_file_whose_format_cannot_be_read_is_left_alone(tmp_path):
    path = tmp_path / "take.wav"
    path.write_bytes(b"not audio")

    error = _unchanged_after_refusal(str(path), {"normalize": True})

    assert "Could not read" in error
