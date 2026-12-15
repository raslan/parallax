import json
import os
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import insert
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.download import Download
from app.models.observatory import ObsEntry
from app.models.settings import Setting, set_setting
from app.observatory_db import get_obs_db
from app.services import media_serve_common, observatory_roots, playback_copy
from app.services.library_folders import attach_folder
from app.services.observatory_keys import name_key
from tests.audio_samples import (
    HEADERLESS_S,
    ffmpeg,
    headerless_mp3,
    needs_ffmpeg,
    raw_aac,
    stated_length,
    tone,
)

pytestmark = needs_ffmpeg

TAGS = ";FFMETADATA1\ntitle=Talk\nartist=Someone\n"
CHAPTERS = "".join(
    f"[CHAPTER]\nTIMEBASE=1/1000\nSTART={a}\nEND={b}\ntitle={t}\n"
    for a, b, t in ((0, 2000, "one"), (2000, 5000, "two"))
)


@pytest.fixture(autouse=True)
def store(tmp_path, monkeypatch):
    folder = tmp_path / "store"
    monkeypatch.setattr(playback_copy, "PLAY_DIR", str(folder))
    return folder


@pytest.fixture
def library(tmp_path):
    folder = tmp_path / "media"
    folder.mkdir()
    return folder


def _opus(path, seconds=5) -> str:
    meta = path.with_suffix(".txt")
    meta.write_text(TAGS + CHAPTERS)
    ffmpeg(
        "-f", "lavfi", "-i", f"sine=f=440:d={seconds}", "-i", meta,
        "-map", "0", "-map_metadata", "1", "-map_chapters", "1", "-c:a", "libopus", "-f", "ogg",
        path,
    )  # fmt: skip
    meta.unlink()
    return str(path)


def _probe(path) -> dict:
    out = subprocess.run(
        [
            "ffprobe", "-v", "error", "-show_entries",
            "format=format_name,duration:format_tags:stream=codec_name:chapter_tags=title",
            "-show_chapters", "-of", "json", str(path),
        ],
        capture_output=True,
        check=True,
    )  # fmt: skip
    return json.loads(out.stdout)


def _packets(path) -> str:
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:a:0", "-c", "copy", "-f", "md5", "-"],
        capture_output=True,
        check=True,
        text=True,
    ).stdout


def _snapshot(folder) -> dict:
    return {
        p.name: (p.stat().st_mtime_ns, p.stat().st_size, p.read_bytes()) for p in folder.iterdir()
    }


def test_opus_is_copied_into_m4a_with_its_audio_tags_and_chapters(library, store):
    src = _opus(library / "a.opus")
    before = _snapshot(library)
    copy = playback_copy.playback_copy(src)
    assert copy is not None and copy.media_type == "audio/mp4"
    assert os.path.dirname(copy.path) == str(store)
    info = _probe(copy.path)
    assert "mp4" in info["format"]["format_name"]
    assert info["streams"][0]["codec_name"] == "opus"
    assert info["format"]["tags"]["title"] == "Talk"
    assert info["format"]["tags"]["artist"] == "Someone"
    assert [c["tags"]["title"] for c in info["chapters"]] == ["one", "two"]
    assert float(info["format"]["duration"]) == pytest.approx(5, abs=0.1)
    assert _packets(copy.path) == _packets(src)
    assert _snapshot(library) == before


@pytest.mark.parametrize("name", ["a.ogg", "a.oga"])
def test_ogg_with_opus_inside_is_copied_too(library, name):
    assert playback_copy.playback_copy(_opus(library / name)) is not None


def test_other_audio_is_served_as_it_is(library, store):
    vorbis = tone(library / "v.ogg", 2, "-c:a", "libvorbis")
    mp3 = tone(library / "a.mp3", 2)
    flac = tone(library / "a.flac", 2)
    (library / "broken.ogg").write_bytes(b"nothing")
    for path in (vorbis, mp3, flac, str(library / "broken.ogg"), str(library / "gone.opus")):
        assert playback_copy.playback_copy(path) is None
    assert not store.exists() or list(store.iterdir()) == []


def test_a_failed_conversion_serves_the_original(library, store, monkeypatch):
    src = _opus(library / "a.opus")
    monkeypatch.setattr(media_serve_common, "remux_audio", lambda *a: False)
    assert playback_copy.playback_copy(src) is None


def _counting(monkeypatch):
    calls = []
    real = media_serve_common.remux_audio

    def remux(src, tmp, args):
        calls.append(src)
        return real(src, tmp, args)

    monkeypatch.setattr(media_serve_common, "remux_audio", remux)
    return calls


def test_requests_for_one_file_share_one_build(library, monkeypatch):
    src = _opus(library / "a.opus")
    calls = _counting(monkeypatch)
    gate = threading.Barrier(6)

    def ask(_):
        gate.wait()
        return playback_copy.playback_copy(src).path

    with ThreadPoolExecutor(6) as pool:
        paths = set(pool.map(ask, range(6)))
    assert len(paths) == 1 and len(calls) == 1


def test_a_changed_file_gets_a_fresh_copy(library):
    src = _opus(library / "a.opus", 3)
    first = playback_copy.playback_copy(src)
    _opus(library / "a.opus", 4)
    second = playback_copy.playback_copy(src)
    assert first.path != second.path
    assert float(_probe(second.path)["format"]["duration"]) == pytest.approx(4, abs=0.1)


def test_only_the_last_few_files_played_are_kept(library, store, monkeypatch):
    monkeypatch.setattr(playback_copy, "KEEP_FILES", 2)
    a, b, c = (_opus(library / f"{n}.opus", 2) for n in "abc")

    def play(path, at):
        copy = playback_copy.playback_copy(path)
        os.utime(copy.path, (at, at))
        return copy

    first_a = play(a, 1000)
    bytes_a = open(first_a.path, "rb").read()
    first_b = play(b, 2000)
    playback_copy.playback_copy(a)
    third = playback_copy.playback_copy(c)
    assert sorted(os.listdir(store)) == sorted(map(os.path.basename, [first_a.path, third.path]))
    assert not os.path.exists(first_b.path)

    play(b, 3000)
    play(c, 4000)
    assert not os.path.exists(first_a.path)
    again = playback_copy.playback_copy(a)
    assert open(again.path, "rb").read() == bytes_a
    assert (again.stat.st_mtime, again.stat.st_size) == (
        first_a.stat.st_mtime,
        first_a.stat.st_size,
    )


@pytest.mark.parametrize("rate", [8000, 11025, 44100])
@pytest.mark.parametrize("mode", [["-q:a", "4"], ["-abr", "1", "-b:a", "32k"]], ids=["vbr", "abr"])
def test_a_variable_bitrate_mp3_is_copied_into_m4a(library, rate, mode):
    src = tone(library / "a.mp3", 3, "-ar", str(rate), "-c:a", "libmp3lame", *mode)
    before = _snapshot(library)
    copy = playback_copy.playback_copy(src)
    assert copy is not None and copy.media_type == "audio/mp4"
    info = _probe(copy.path)
    assert "mp4" in info["format"]["format_name"]
    assert info["streams"][0]["codec_name"] == "mp3"
    assert _packets(copy.path) == _packets(src)
    assert _snapshot(library) == before


NO_LENGTH = {
    "a.mp3": ["-c:a", "libmp3lame", "-write_xing", "0", "-f", "mp3"],
    "a.aac": ["-c:a", "aac", "-write_id3v2", "1", "-f", "adts"],
}


@pytest.mark.parametrize("build", [headerless_mp3, raw_aac])
def test_a_file_with_no_stated_length_is_sent_in_a_form_that_states_it(library, build):
    name = "a.mp3" if build is headerless_mp3 else "a.aac"
    src = build(library / name)
    assert abs(stated_length(src) - HEADERLESS_S) > 5
    before = _snapshot(library)
    copy = playback_copy.playback_copy(src)
    assert copy is not None and copy.media_type == "audio/mp4"
    assert stated_length(copy.path) == pytest.approx(HEADERLESS_S, abs=0.3)
    assert _probe(copy.path)["streams"][0]["codec_name"] in ("mp3", "aac")
    assert _snapshot(library) == before


@pytest.mark.parametrize("name", sorted(NO_LENGTH))
def test_the_copy_of_a_file_with_no_length_keeps_its_tags_and_chapters(library, name):
    codec = NO_LENGTH[name]
    src = library / name
    meta = src.with_suffix(".txt")
    meta.write_text(TAGS + CHAPTERS)
    ffmpeg(
        "-f", "lavfi", "-i", "sine=d=5", "-i", meta,
        "-map", "0", "-map_metadata", "1", "-map_chapters", "1", *codec, src,
    )  # fmt: skip
    meta.unlink()
    copy = playback_copy.playback_copy(str(src))
    info = _probe(copy.path)
    assert "mp4" in info["format"]["format_name"]
    assert info["format"]["tags"]["title"] == "Talk"
    assert info["format"]["tags"]["artist"] == "Someone"
    assert [c["tags"]["title"] for c in info["chapters"]] == ["one", "two"]
    if name == "a.mp3":
        assert _packets(copy.path) == _packets(src)


def test_a_file_with_no_length_is_served_by_a_route_as_its_copy(lib_env, library):
    src = raw_aac(library / "a.aac")
    with lib_env.Session() as db:
        lib = AudioLibrary(name="L", path=str(library))
        db.add(lib)
        db.flush()
        row = AudioFile(library_id=lib.id, path=src, filename="a.aac")
        db.add(row)
        db.commit()
        file_id = row.id
    _check_served(lib_env.client, f"/api/audio-files/{file_id}/stream", src)


def _check_served(client, url, src):
    full = client.get(url)
    assert full.status_code == 200
    assert full.headers["content-type"] == "audio/mp4"
    assert full.content[4:8] == b"ftyp"
    part = client.get(url, headers={"Range": "bytes=4-7"})
    assert part.status_code == 206 and part.content == b"ftyp"
    assert part.headers["content-range"] == f"bytes 4-7/{len(full.content)}"
    resumed = client.get(url, headers={"Range": "bytes=4-7", "If-Range": full.headers["etag"]})
    assert resumed.status_code == 206
    assert os.path.getsize(src) > 0


def test_the_audio_library_stream_sends_m4a(lib_env, library):
    src = _opus(library / "a.opus")
    with lib_env.Session() as db:
        lib = AudioLibrary(name="L", path=str(library))
        db.add(lib)
        attach_folder(db, lib)
        db.flush()
        row = AudioFile(library_id=lib.id, path=src, filename="a.opus")
        db.add(row)
        db.commit()
        file_id, folder_id = row.id, lib.folder_id
    _check_served(lib_env.client, f"/api/audio-files/{file_id}/stream", src)

    assert lib_env.client.delete(f"/api/library-folders/{folder_id}").status_code == 204
    assert not os.path.exists(playback_copy.PLAY_DIR)


def test_the_organize_file_route_sends_m4a(client, engine, library):
    _opus(library / "a.opus")
    with sessionmaker(bind=engine)() as db:
        set_setting(db, "organize_root", os.path.realpath(library))
    try:
        url = f"/api/organize/file?path={os.path.realpath(library)}/a.opus"
        _check_served(client, url, str(library / "a.opus"))
    finally:
        with sessionmaker(bind=engine)() as db:
            db.query(Setting).filter(Setting.key == "organize_root").delete()
            db.commit()


def test_the_download_stream_sends_m4a(client, engine, library):
    src = _opus(library / "a.opus")
    with sessionmaker(bind=engine)() as db:
        row = Download(url="u", output_dir=str(library), output_path=src)
        db.add(row)
        db.commit()
        download_id = row.id
    try:
        _check_served(client, f"/api/downloads/{download_id}/stream", src)
    finally:
        with sessionmaker(bind=engine)() as db:
            db.query(Download).filter(Download.id == download_id).delete()
            db.commit()


def test_the_observatory_file_route_sends_m4a_and_removal_leaves_nothing(client, obs_db, library):
    _opus(library / "a.opus")
    sessions = sessionmaker(bind=obs_db.get_bind())

    def override():
        with sessions() as session:
            yield session

    app.dependency_overrides[get_obs_db] = override
    root = observatory_roots.add_root(obs_db, os.path.realpath(library))
    obs_db.execute(
        insert(ObsEntry),
        [
            dict(
                root_id=root.id,
                rel_path="a.opus",
                folder="",
                name="a.opus",
                name_key=name_key("a.opus"),
                kind="audio",
                size=1,
                mtime=1.0,
                missing=False,
            )
        ],
    )
    obs_db.commit()
    url = f"/api/observatory/file?path=a.opus&root={root.id}"
    _check_served(client, url, str(library / "a.opus"))

    assert client.delete(f"/api/observatory/roots/{root.id}?keep=false").status_code == 204
    assert not os.path.exists(playback_copy.PLAY_DIR)


def test_purge_all_leaves_nothing(lib_env, library):
    playback_copy.playback_copy(_opus(library / "a.opus"))
    assert lib_env.client.post("/api/settings/purge-library-data").status_code == 204
    assert not os.path.exists(playback_copy.PLAY_DIR)


def test_the_store_is_wiped_on_boot(library, request):
    playback_copy.playback_copy(_opus(library / "a.opus"))
    assert os.listdir(playback_copy.PLAY_DIR)
    request.getfixturevalue("client")
    assert not os.path.exists(playback_copy.PLAY_DIR)
