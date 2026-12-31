import subprocess

import mutagen
import pytest
from mutagen.mp4 import MP4
from sqlalchemy.orm import sessionmaker

from app.api.originals import KINDS
from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibFavorite
from app.models.original import Backup
from app.services import audio_compressor as ac
from app.services import audio_toolbox as at
from app.services import observatory_data as user_data
from app.services import observatory_repath, originals_catalogue
from tests.audio_samples import needs_ffmpeg, stated_length, tone
from tests.test_audio_cover_art import _attach, _covers

pytestmark = [pytest.mark.media, needs_ffmpeg]

CUSTOM = "----:com.apple.iTunes:mood"


@pytest.fixture
def db(fs_db, monkeypatch):
    monkeypatch.setattr(ac, "SessionLocal", fs_db)
    monkeypatch.setattr(at, "SessionLocal", fs_db)
    return fs_db


@pytest.fixture(autouse=True)
def stars(obs_db, fs_db, monkeypatch):
    sessions = sessionmaker(bind=obs_db.get_bind())
    for module in (user_data, observatory_repath):
        monkeypatch.setattr(module, "ObsSession", sessions)
        monkeypatch.setattr(module, "SessionLocal", fs_db)
    return obs_db


@pytest.fixture(scope="module")
def picture(tmp_path_factory) -> bytes:
    path = tmp_path_factory.mktemp("picture") / "front.png"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=red:s=32x32", "-frames:v", "1", path],
        check=True,
    )
    return path.read_bytes()


def _opus(tmp_path, name: str = "take.opus") -> str:
    path = tone(tmp_path / name, 6, "-c:a", "libopus", "-b:a", "96k")
    audio = mutagen.File(path)
    audio["title"] = ["Field notes"]
    audio["albumartist"] = ["Archive"]
    audio["mood"] = ["calm"]
    audio.save()
    return path


def _catalogue(db, path: str, codec: str = "opus") -> None:
    with db() as session:
        lib = AudioLibrary(name=path, path=path.rsplit("/", 1)[0])
        session.add(lib)
        session.commit()
        session.add(
            AudioFile(
                library_id=lib.id,
                path=path,
                filename=path.rsplit("/", 1)[1],
                extension="." + path.rsplit(".", 1)[1],
                codec_name=codec,
                bitrate=96000,
                duration=6.0,
            )
        )
        session.commit()


def _packets(path: str) -> list[str]:
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-map", "0:a:0", "-c", "copy", "-f", "framemd5", "-"],
        capture_output=True,
        text=True,
        check=True,
    )
    return [line.split(",")[5] for line in out.stdout.splitlines() if not line.startswith("#")]


def _codec(path: str) -> str:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name"]
        + ["-of", "csv=p=0", path],
        capture_output=True,
        text=True,
        check=True,
    )
    return out.stdout.strip()


def _paths(db) -> list[str]:
    with db() as session:
        return [row.path for row in session.query(AudioFile).all()]


def test_repackage_keeps_the_audio_tags_and_cover(db, tmp_path, picture):
    src = _opus(tmp_path)
    _attach(src, picture)
    _catalogue(db, src)
    before = _packets(src)

    ok, error = at._toolbox_fix_one(src, {"to_m4a": True}, False, 1)

    assert ok, error
    out = str(tmp_path / "take.m4a")
    assert not (tmp_path / "take.opus").exists()
    assert _packets(out) == before
    tags = MP4(out).tags
    assert tags["\xa9nam"] == ["Field notes"]
    assert tags["aART"] == ["Archive"]
    assert [bytes(v) for v in tags[CUSTOM]] == [b"calm"]
    assert _covers(out) == [picture]
    assert _paths(db) == [out]


def test_repackage_leaves_other_audio_alone(db, tmp_path):
    src = tone(tmp_path / "take.mp3")
    _catalogue(db, src, "mp3")

    ok, error = at._toolbox_fix_one(src, {"to_m4a": True}, False, 1)

    assert not ok
    assert "Opus" in error
    assert sorted(p.name for p in tmp_path.glob("take*")) == ["take.mp3"]


def test_repackage_never_writes_over_another_file(db, tmp_path):
    src = _opus(tmp_path)
    other = tmp_path / "take.m4a"
    other.write_bytes(b"someone else's")
    _catalogue(db, src)

    ok, error = at._toolbox_fix_one(src, {"to_m4a": True}, False, 1)

    assert not ok, error
    assert other.read_bytes() == b"someone else's"
    assert (tmp_path / "take.opus").exists()


@pytest.mark.parametrize("fix", [{"trim_start": 1}, {"channel_op": "mono"}])
def test_toolbox_can_fix_a_repackaged_file(db, tmp_path, fix):
    src = _opus(tmp_path)
    _catalogue(db, src)
    ok, error = at._toolbox_fix_one(src, {"to_m4a": True}, False, 1)
    assert ok, error
    out = str(tmp_path / "take.m4a")

    ok, error = at._toolbox_fix_one(out, fix, False, 1)

    assert ok, error
    assert _codec(out) == "opus"
    assert [bytes(v) for v in MP4(out).tags[CUSTOM]] == [b"calm"]


def test_compress_can_write_opus_into_m4a(db, tmp_path):
    src = _opus(tmp_path)
    _catalogue(db, src)

    ok, error = ac._compress_one(src, "libopus", ".m4a", 48, 1, keep_original=False)

    assert ok, error
    out = str(tmp_path / "take.m4a")
    assert _codec(out) == "opus"
    assert stated_length(out) == pytest.approx(6, abs=0.1)
    assert MP4(out).tags["\xa9nam"] == ["Field notes"]


def test_a_star_follows_the_new_file_name(db, stars, tmp_path):
    src = _opus(tmp_path)
    _catalogue(db, src)
    with db() as session:
        session.add(LibraryFolder(id=5, name="r", path=str(tmp_path.resolve())))
        session.commit()
    user_data.set_favorite(stars, 5, "take.opus", True)

    ok, error = at._toolbox_fix_one(src, {"to_m4a": True}, True, 1)

    assert ok, error
    assert [f.rel_path for f in stars.query(ObsLibFavorite)] == ["take.m4a"]

    with db() as session:
        originals_catalogue.restore(KINDS["audio"], session, session.query(Backup).one())

    assert [f.rel_path for f in stars.query(ObsLibFavorite)] == ["take.opus"]
