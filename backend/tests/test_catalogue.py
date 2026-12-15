import unicodedata
from datetime import datetime

from app.models.audio_file import AudioFile
from app.models.file import File
from app.models.image import ImageFile

ALWAYS = {"id", "kind", "library_id", "rel_path", "name", "has_thumbnail", "has", "missing"}
ALLOWED = ALWAYS | {
    "size", "mtime", "added_at", "taken_at", "width", "height", "duration", "orientation",
    "live_clip", "codec",
}  # fmt: skip


def _folder(env, path, kinds):
    resp = env.client.post("/api/library-folders", json={"path": str(path), "kinds": kinds})
    assert resp.status_code == 201
    body = resp.json()
    return body["id"], {lib["kind"]: lib["id"] for lib in body["libraries"]}


def _seed(env, root, libs):
    with env.Session() as s:
        s.add(
            File(
                library_id=libs["video"],
                path=str(root / "a" / "clip.mp4"),
                filename="clip.mp4",
                size=10,
                duration=5.0,
                codec_name="h264",
                file_width=640,
                file_height=360,
                file_date=100.0,
                file_mtime=90.0,
                created_at=datetime(2026, 1, 2),
                phash=7,
                phash_frames="[1,2]",
                phash_scanned_at=datetime(2026, 1, 2),
            )
        )
        s.add(
            File(library_id=libs["video"], path=str(root / "bare.mp4"), filename="bare.mp4", size=1)
        )
        s.add(
            ImageFile(
                library_id=libs["image"],
                path=str(root / "pic.jpg"),
                filename="pic.jpg",
                extension="jpg",
                size=3,
                width=10,
                height=20,
                exif_date=50.0,
                phash=9,
            )
        )
        s.add(
            AudioFile(
                library_id=libs["audio"],
                path=str(root / "x.mp3"),
                filename="x.mp3",
                size=2,
                duration=3.0,
                codec_name="mp3",
                shared_audio="[]",
            )
        )
        s.commit()


def test_every_kind_has_the_same_shape(lib_env, tmp_path):
    (tmp_path / "m").mkdir()
    fid, libs = _folder(lib_env, tmp_path / "m", ["video", "image", "audio"])
    _seed(lib_env, tmp_path / "m", libs)

    rows = lib_env.client.get("/api/catalogue", params={"folder_id": fid}).json()

    assert len(rows) == 4
    assert all(ALWAYS <= set(r) <= ALLOWED for r in rows)
    assert not any("path" in r or "phash_frames" in r for r in rows)
    bare = next(r for r in rows if r["name"] == "bare.mp4")
    assert "duration" not in bare and "width" not in bare


def test_a_kind_filter_returns_only_that_kind(lib_env, tmp_path):
    (tmp_path / "m").mkdir()
    fid, libs = _folder(lib_env, tmp_path / "m", ["video", "image", "audio"])
    _seed(lib_env, tmp_path / "m", libs)

    for kind, count in (("video", 2), ("image", 1), ("audio", 1)):
        rows = lib_env.client.get("/api/catalogue", params={"folder_id": fid, "kind": kind}).json()
        assert {r["kind"] for r in rows} == {kind}
        assert len(rows) == count


def test_has_flags_are_true_only_when_the_value_exists(lib_env, tmp_path):
    (tmp_path / "m").mkdir()
    fid, libs = _folder(lib_env, tmp_path / "m", ["video", "image", "audio"])
    _seed(lib_env, tmp_path / "m", libs)

    rows = lib_env.client.get("/api/catalogue", params={"folder_id": fid}).json()
    by_name = {r["name"]: r for r in rows}

    def flags(name):
        row = by_name[name]
        return sorted(row["has"]), sorted(row["missing"])

    assert flags("clip.mp4") == (["phash", "phash_frames"], ["byte_hash", "fingerprint"])
    assert flags("bare.mp4") == ([], ["byte_hash", "fingerprint", "phash", "phash_frames"])
    assert flags("pic.jpg") == (["phash"], ["detections"])
    assert flags("x.mp3") == (["fingerprint"], [])


def test_fields_map_per_kind(lib_env, tmp_path):
    (tmp_path / "m").mkdir()
    fid, libs = _folder(lib_env, tmp_path / "m", ["video", "image", "audio"])
    _seed(lib_env, tmp_path / "m", libs)

    rows = lib_env.client.get("/api/catalogue", params={"folder_id": fid}).json()
    by_name = {r["name"]: r for r in rows}

    clip = by_name["clip.mp4"]
    assert (clip["rel_path"], clip["taken_at"], clip["mtime"]) == ("a/clip.mp4", 100.0, 90.0)
    assert (clip["width"], clip["height"], clip["duration"], clip["codec"]) == (
        640,
        360,
        5.0,
        "h264",
    )
    assert clip["added_at"].startswith("2026-01-02")
    pic = by_name["pic.jpg"]
    assert (pic["taken_at"], pic["width"], pic.get("duration")) == (50.0, 10, None)
    assert by_name["x.mp3"]["duration"] == 3.0


def test_rel_path_is_nfc(lib_env, tmp_path):
    (tmp_path / "m").mkdir()
    fid, libs = _folder(lib_env, tmp_path / "m", ["audio"])
    nfd = unicodedata.normalize("NFD", "café.mp3")
    with lib_env.Session() as s:
        s.add(
            AudioFile(
                library_id=libs["audio"], path=str(tmp_path / "m" / nfd), filename=nfd, size=1
            )
        )
        s.commit()

    row = lib_env.client.get("/api/catalogue", params={"folder_id": fid}).json()[0]

    assert row["rel_path"] == unicodedata.normalize("NFC", "café.mp3")


def test_thumbnail_flag_and_unknown_folder(lib_env, tmp_path):
    from app.services import scanner

    (tmp_path / "m").mkdir()
    fid, libs = _folder(lib_env, tmp_path / "m", ["video"])
    with lib_env.Session() as s:
        f = File(library_id=libs["video"], path=str(tmp_path / "m" / "t.mp4"), filename="t.mp4")
        s.add(f)
        s.commit()
        file_id = f.id
    open(f"{scanner.THUMBNAILS_DIR}/{file_id}.jpg", "wb").close()

    row = lib_env.client.get("/api/catalogue", params={"folder_id": fid}).json()[0]

    assert row["has_thumbnail"] is True
    assert lib_env.client.get("/api/catalogue", params={"folder_id": 99999}).status_code == 404
