"""Embedded cover art survives Audio Compress and Audio Toolbox, for every format they write.

Real ffmpeg on generated media. The pictures are put into the sources with mutagen and read back
out of the results with ffmpeg and ffprobe.
"""

import base64
import json
import subprocess

import mutagen
import pytest
from mutagen.asf import ASFByteArrayAttribute
from mutagen.flac import FLAC, Picture
from mutagen.id3 import APIC, ID3, ID3NoHeaderError
from mutagen.mp4 import MP4, MP4Cover

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.job import Job, JobLog, JobStatus, JobType
from app.services import audio_compressor as ac
from app.services import audio_cover, media_length
from app.services import audio_toolbox as at
from tests.audio_samples import ffmpeg, needs_ffmpeg

pytestmark = needs_ffmpeg

SECONDS = 6

# extension -> (encoder that writes it, the codec name ffprobe then reports)
FORMATS = {
    ".mp3": (["-c:a", "libmp3lame"], "mp3"),
    ".m4a": (["-c:a", "aac"], "aac"),
    ".m4b": (["-c:a", "aac", "-f", "mp4"], "aac"),
    ".flac": (["-c:a", "flac"], "flac"),
    ".opus": (["-c:a", "libopus"], "opus"),
    ".ogg": (["-c:a", "libvorbis"], "vorbis"),
    ".oga": (["-c:a", "libvorbis", "-f", "ogg"], "vorbis"),
    ".wav": (["-c:a", "pcm_s16le"], "pcm_s16le"),
    ".aiff": (["-c:a", "pcm_s16be"], "pcm_s16be"),
    ".aac": (["-c:a", "aac", "-f", "adts"], "aac"),
    ".wma": (["-c:a", "wmav2"], "wmav2"),
}

TARGETS = {"opus": ("libopus", ".opus"), "aac": ("aac", ".m4a"), "mp3": ("libmp3lame", ".mp3")}


@pytest.fixture
def db(fs_db, monkeypatch):
    monkeypatch.setattr(ac, "SessionLocal", fs_db)
    monkeypatch.setattr(at, "SessionLocal", fs_db)
    return fs_db


@pytest.fixture(scope="module")
def pictures(tmp_path_factory) -> dict[str, bytes]:
    folder = tmp_path_factory.mktemp("pictures")
    out = {}
    for name, colour in (("front.png", "red"), ("back.jpg", "blue"), ("anim.gif", "green")):
        ffmpeg("-f", "lavfi", "-i", f"color={colour}:s=64x48", "-frames:v", "1", folder / name)
        out[name.split(".")[0]] = (folder / name).read_bytes()
    return out


def _mime(data: bytes) -> str:
    if data.startswith(b"\x89PNG"):
        return "image/png"
    return "image/gif" if data.startswith(b"GIF") else "image/jpeg"


def _flac_picture(data: bytes, kind: int) -> Picture:
    picture = Picture()
    picture.type, picture.mime, picture.data = kind, _mime(data), data
    return picture


def _attach(path: str, *images: bytes) -> None:
    """Embed `images` in `path` the way its format stores cover art: the first as the front."""
    kinds = [3, *[4] * (len(images) - 1)]
    pairs = list(zip(images, kinds, strict=True))
    if path.endswith((".mp3", ".aac", ".wav", ".aiff", ".aif")):
        if path.endswith((".mp3", ".aac")):
            try:
                tags, target = ID3(path), None
            except ID3NoHeaderError:
                tags, target = ID3(), None
        else:
            target = mutagen.File(path)
            if target.tags is None:
                target.add_tags()
            tags = target.tags
        for n, (data, kind) in enumerate(pairs):
            tags.add(APIC(encoding=3, mime=_mime(data), type=kind, desc=f"p{n}", data=data))
        if target is None:
            tags.save(path)
        else:
            target.save()
        return
    audio = mutagen.File(path)
    if isinstance(audio, MP4):
        audio["covr"] = [
            MP4Cover(d, MP4Cover.FORMAT_PNG if _mime(d) == "image/png" else MP4Cover.FORMAT_JPEG)
            for d in images
        ]
    elif isinstance(audio, FLAC):
        for data, kind in pairs:
            audio.add_picture(_flac_picture(data, kind))
    elif path.endswith(".wma"):
        audio["WM/Picture"] = [
            ASFByteArrayAttribute(
                bytes([kind])
                + len(data).to_bytes(4, "little")
                + f"{_mime(data)}\0\0".encode("utf-16-le")
                + data
            )
            for data, kind in pairs
        ]
    else:
        audio["metadata_block_picture"] = [
            base64.b64encode(_flac_picture(d, k).write()).decode() for d, k in pairs
        ]
    audio.save()


def _source(tmp_path, ext: str, *images: bytes, name: str = "take") -> str:
    path = str(tmp_path / f"{name}{ext}")
    ffmpeg("-f", "lavfi", "-i", f"sine=f=440:d={SECONDS}", "-ac", "2", *FORMATS[ext][0], path)
    if images:
        _attach(path, *images)
        assert _covers(path) == list(images), "the generated source must carry its pictures"
    return path


def _streams(path: str) -> list[dict]:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-of", "json", path],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(out.stdout)["streams"]


def _covers(path: str) -> list[bytes]:
    """The bytes of every attached picture ffmpeg finds in `path`, in order."""
    found = []
    for stream in _streams(path):
        if not stream.get("disposition", {}).get("attached_pic"):
            continue
        out = subprocess.run(
            ["ffmpeg", "-v", "error", "-i", path, "-map", f"0:{stream['index']}"]
            + ["-c", "copy", "-f", "image2pipe", "pipe:1"],
            capture_output=True,
            check=True,
        )
        found.append(out.stdout)
    return found


def _real_video(path: str) -> list[dict]:
    return [
        s
        for s in _streams(path)
        if s["codec_type"] == "video" and not s.get("disposition", {}).get("attached_pic")
    ]


def _compress(src: str, target: str) -> str:
    encoder, ext = TARGETS[target]
    ok, error = ac._compress_one(src, encoder, ext, 96, 1, keep_original=False)
    assert ok, error
    return src.rsplit(".", 1)[0] + ext


def _catalogue(db, *paths: str) -> list[int]:
    """Rows as a scan would leave them: the toolbox picks its encoder from the codec."""
    with db() as session:
        lib = AudioLibrary(name=f"L{paths[0]}", path=paths[0].rsplit("/", 1)[0])
        session.add(lib)
        session.commit()
        rows = [
            AudioFile(
                library_id=lib.id,
                path=p,
                filename=p.rsplit("/", 1)[1],
                extension="." + p.rsplit(".", 1)[1],
                codec_name=FORMATS["." + p.rsplit(".", 1)[1]][1],
                bitrate=96000,
                duration=float(SECONDS),
            )
            for p in paths
        ]
        session.add_all(rows)
        session.commit()
        return [r.id for r in rows]


@pytest.mark.parametrize("target", TARGETS)
@pytest.mark.parametrize("ext", FORMATS)
def test_compress_keeps_the_cover_art(db, tmp_path, pictures, ext, target):
    src = _source(tmp_path, ext, pictures["front"])

    out = _compress(src, target)

    assert _covers(out) == [pictures["front"]]
    assert _real_video(out) == []
    assert media_length.packet_length(out) == pytest.approx(SECONDS, abs=0.5)


@pytest.mark.parametrize("fix", [{"trim_start": 1, "trim_end": 1}, {"channel_op": "mono"}])
@pytest.mark.parametrize("ext", FORMATS)
def test_toolbox_keeps_the_cover_art(db, tmp_path, pictures, ext, fix):
    src = _source(tmp_path, ext, pictures["front"])
    _catalogue(db, src)

    ok, error = at._toolbox_fix_one(src, fix, False, 1)

    assert ok, error
    assert _covers(src) == [pictures["front"]]
    assert _real_video(src) == []
    expected = SECONDS - 2 if "trim_start" in fix else SECONDS
    assert media_length.packet_length(src) == pytest.approx(expected, abs=0.5)


@pytest.mark.parametrize("target", TARGETS)
@pytest.mark.parametrize("ext", [".mp3", ".m4a", ".flac", ".opus"])
def test_every_picture_is_kept_not_only_the_first(db, tmp_path, pictures, ext, target):
    src = _source(tmp_path, ext, pictures["front"], pictures["back"])

    assert _covers(_compress(src, target)) == [pictures["front"], pictures["back"]]


@pytest.mark.parametrize("ext", [".mp3", ".m4a", ".opus"])
def test_tags_and_chapters_are_still_there_beside_the_picture(db, tmp_path, pictures, ext):
    plain = _source(tmp_path, ".m4a", name="plain")
    meta = tmp_path / "meta.txt"
    meta.write_text(
        ";FFMETADATA1\ntitle=Field notes\n"
        "[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=3000\ntitle=One\n"
        "[CHAPTER]\nTIMEBASE=1/1000\nSTART=3000\nEND=6000\ntitle=Two\n"
    )
    src = str(tmp_path / "book.m4a")
    ffmpeg("-i", plain, "-i", meta, "-map_metadata", "1", "-map_chapters", "1", "-c", "copy", src)
    _attach(src, pictures["front"])
    target = {".mp3": "mp3", ".m4a": "aac", ".opus": "opus"}[ext]

    out = _compress(src, target)

    probed = json.loads(
        subprocess.run(
            ["ffprobe", "-v", "error", "-show_format", "-show_streams", "-show_chapters"]
            + ["-of", "json", out],
            capture_output=True,
            text=True,
            check=True,
        ).stdout
    )
    tags = [probed["format"].get("tags", {}), *[s.get("tags", {}) for s in probed["streams"]]]
    assert any(t.get("title") == "Field notes" for t in tags)
    assert [c["tags"]["title"] for c in probed["chapters"]] == ["One", "Two"]
    assert _covers(out) == [pictures["front"]]


def test_a_bmp_picture_goes_into_m4a_too(db, tmp_path):
    ffmpeg("-f", "lavfi", "-i", "color=red:s=64x48", "-frames:v", "1", tmp_path / "c.bmp")
    bmp = (tmp_path / "c.bmp").read_bytes()
    src = _source(tmp_path, ".mp3")
    tags = ID3(src)
    tags.add(APIC(encoding=3, mime="image/bmp", type=3, desc="", data=bmp))
    tags.save(src)

    assert _covers(_compress(src, "aac")) == [bmp]


def _with_video_track(tmp_path, picture: bytes) -> str:
    """An .m4a that also holds a real video track, beside its cover."""
    path = str(tmp_path / "clip.m4a")
    ffmpeg(
        "-f", "lavfi", "-i", f"testsrc=d={SECONDS}:s=64x64:r=10",
        "-f", "lavfi", "-i", f"sine=d={SECONDS}",
        "-c:v", "mpeg4", "-c:a", "aac", "-f", "mp4", path,
    )  # fmt: skip
    _attach(path, picture)
    assert len(_real_video(path)) == 1
    return path


@pytest.mark.parametrize("target", TARGETS)
def test_compress_does_not_copy_a_real_video_track(db, tmp_path, pictures, target):
    out = _compress(_with_video_track(tmp_path, pictures["front"]), target)

    assert _real_video(out) == []
    assert _covers(out) == [pictures["front"]]


def test_toolbox_does_not_copy_a_real_video_track(db, tmp_path, pictures):
    src = _with_video_track(tmp_path, pictures["front"])
    _catalogue(db, src)

    ok, error = at._toolbox_fix_one(src, {"trim_end": 1}, False, 1)

    assert ok, error
    assert _real_video(src) == []
    assert _covers(src) == [pictures["front"]]


def _job(db, kind: str) -> int:
    with db() as session:
        job = Job(type=kind, status=JobStatus.PENDING)
        session.add(job)
        session.commit()
        return job.id


def test_a_picture_the_new_format_cannot_hold_is_logged_not_an_error(db, tmp_path, pictures):
    """M4A has no picture type for GIF."""
    src = str(tmp_path / "take.mp3")
    ffmpeg("-f", "lavfi", "-i", f"sine=d={SECONDS}", "-c:a", "libmp3lame", "-b:a", "320k", src)
    _attach(src, pictures["anim"], pictures["back"])
    job_id = _job(db, JobType.AUDIO_COMPRESS)

    ac.run_audio_compress_job(job_id, [src], "aac", 96, keep_original=False)

    with db() as session:
        assert session.get(Job, job_id).status == JobStatus.COMPLETED
        warnings = [
            log.message for log in session.query(JobLog).filter_by(job_id=job_id, level="warning")
        ]
    assert len(warnings) == 1
    assert warnings[0].startswith("take.mp3: ")
    assert "GIF" in warnings[0]
    assert _covers(str(tmp_path / "take.m4a")) == [pictures["back"]]


def test_toolbox_job_logs_what_could_not_be_carried_over(db, tmp_path, pictures, monkeypatch):
    src = _source(tmp_path, ".mp3", pictures["front"])
    ids = _catalogue(db, src)
    job_id = _job(db, JobType.AUDIO_TOOLBOX)
    monkeypatch.setattr(audio_cover, "copy_pictures", lambda src, out: ["left out"])

    at.run_audio_toolbox_job(job_id, ids, {"channel_op": "mono"}, False)

    with db() as session:
        assert session.get(Job, job_id).status == JobStatus.COMPLETED
        logs = session.query(JobLog).filter_by(job_id=job_id, level="warning").all()
        assert [log.message for log in logs] == ["take.mp3: left out"]


def test_unreadable_tags_are_reported_not_raised(tmp_path):
    damaged = tmp_path / "take.m4a"
    damaged.write_bytes(b"\x00\x00\x00\x20ftypM4A " + b"\xff" * 64)

    notes = audio_cover.copy_pictures(str(damaged), str(tmp_path / "out.mp3"))

    assert len(notes) == 1
    assert "cover art" in notes[0]


@pytest.mark.parametrize("flow", ["compress", "toolbox"])
def test_a_failed_picture_write_leaves_the_source_alone(db, tmp_path, pictures, monkeypatch, flow):
    src = _source(tmp_path, ".mp3", pictures["front"])
    _catalogue(db, src)
    with open(src, "rb") as fh:
        before = fh.read()

    def broken(*_args):
        raise OSError("disk full")

    monkeypatch.setattr(audio_cover, "_write", broken)
    if flow == "compress":
        ok, error = ac._compress_one(src, "libmp3lame", ".mp3", 64, 1, keep_original=False)
    else:
        ok, error = at._toolbox_fix_one(src, {"channel_op": "mono"}, False, 1)

    assert not ok
    assert "disk full" in error
    with open(src, "rb") as fh:
        assert fh.read() == before
    assert sorted(p.name for p in tmp_path.iterdir() if p.suffix == ".mp3") == ["take.mp3"]
