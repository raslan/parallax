import json
import os
import unicodedata
from datetime import datetime

from app.models.audio_file import AudioFile
from app.models.file import File
from app.models.image import ImageDetection, ImageFile

ALWAYS = {"id", "kind", "library_id", "rel_path", "name", "has_thumbnail", "has", "missing"}
ALLOWED = ALWAYS | {
    "size", "mtime", "added_at", "taken_at", "width", "height", "duration", "orientation",
    "live_clip", "codec", "bitrate", "fps", "disk_rel_path", "status", "scanned",
    "camera", "scan_error", "audio_count", "audio_langs", "audio_codecs", "sub_langs", "channels",
    "sample_rate",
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
                video_bitrate=4_000_000,
                file_fps=29.97,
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
                bitrate=128_000,
                sample_rate=44100,
                channels=2,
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

    assert flags("clip.mp4") == (
        ["phash", "phash_frames"],
        ["byte_hash", "fingerprint", "thumbnails"],
    )
    assert flags("bare.mp4") == (
        [],
        ["byte_hash", "fingerprint", "phash", "phash_frames", "thumbnails"],
    )
    assert flags("pic.jpg") == (["phash"], ["detections", "thumbnails"])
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
    assert clip["bitrate"] == 4_000_000
    assert "bitrate" not in by_name["bare.mp4"]
    assert clip["fps"] == 29.97
    assert "fps" not in by_name["bare.mp4"]
    assert clip["added_at"].startswith("2026-01-02")
    pic = by_name["pic.jpg"]
    assert (pic["taken_at"], pic["width"], pic.get("duration")) == (50.0, 10, None)
    assert (by_name["x.mp3"]["duration"], by_name["x.mp3"]["bitrate"]) == (3.0, 128_000)


def test_heavy_audio_values(lib_env, tmp_path):
    (tmp_path / "m").mkdir()
    fid, libs = _folder(lib_env, tmp_path / "m", ["video", "image", "audio"])
    _seed(lib_env, tmp_path / "m", libs)

    resp = lib_env.client.get(
        "/api/catalogue/heavy",
        params={"folder_id": fid, "kind": "audio", "fields": "shared_audio"},
    )

    assert resp.status_code == 200
    (row,) = resp.json()
    assert row["shared_audio"] == "[]"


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
    assert row["disk_rel_path"] == nfd


def test_disk_rel_path_is_left_out_when_nfc_already_matches(lib_env, tmp_path):
    (tmp_path / "m").mkdir()
    fid, libs = _folder(lib_env, tmp_path / "m", ["audio"])
    name = unicodedata.normalize("NFC", "café.mp3")
    with lib_env.Session() as s:
        s.add(
            AudioFile(
                library_id=libs["audio"], path=str(tmp_path / "m" / name), filename=name, size=1
            )
        )
        s.commit()

    row = lib_env.client.get("/api/catalogue", params={"folder_id": fid}).json()[0]

    assert "disk_rel_path" not in row


def test_thumbnail_flag_and_unknown_folder(lib_env, tmp_path):
    from app.services import thumbs

    (tmp_path / "m").mkdir()
    fid, libs = _folder(lib_env, tmp_path / "m", ["video"])
    with lib_env.Session() as s:
        f = File(library_id=libs["video"], path=str(tmp_path / "m" / "t.mp4"), filename="t.mp4")
        s.add(f)
        s.commit()
        file_id = f.id
    os.makedirs(os.path.dirname(thumbs.path_of("video", file_id)), exist_ok=True)
    open(thumbs.path_of("video", file_id), "wb").close()

    row = lib_env.client.get("/api/catalogue", params={"folder_id": fid}).json()[0]

    assert row["has_thumbnail"] is True
    assert lib_env.client.get("/api/catalogue", params={"folder_id": 99999}).status_code == 404


def test_video_rows_carry_status_and_scanned(lib_env, tmp_path):
    (tmp_path / "m").mkdir()
    fid, libs = _folder(lib_env, tmp_path / "m", ["video"])
    with lib_env.Session() as s:
        s.add(File(library_id=libs["video"], path=str(tmp_path / "m" / "a.mp4"), filename="a.mp4",
                   size=1, status="done", scanned_at=datetime(2026, 1, 2)))  # fmt: skip
        s.add(File(library_id=libs["video"], path=str(tmp_path / "m" / "b.mp4"), filename="b.mp4",
                   size=1, status="unknown"))  # fmt: skip
        s.commit()
    got = lib_env.client.get("/api/catalogue", params={"folder_id": fid}).json()
    rows = {r["name"]: r for r in got}
    assert (rows["a.mp4"]["status"], rows["a.mp4"]["scanned"]) == ("done", True)
    assert (rows["b.mp4"]["status"], rows["b.mp4"]["scanned"]) == ("unknown", False)


def _heavy_seed(lib_env, root):
    fid, libs = _folder(lib_env, root, ["video", "image"])
    big = 2**62 + 1
    with lib_env.Session() as s:
        s.add(File(library_id=libs["video"], path=str(root / "top.mp4"), filename="top.mp4", size=1,
                   phash=big, byte_hash="ab", audio_tracks='[{"codec": "aac"}]'))  # fmt: skip
        s.add(File(library_id=libs["video"], path=str(root / "d" / "in.mp4"), filename="in.mp4",
                   size=1))  # fmt: skip
        s.add(File(library_id=libs["video"], path=str(root / "d" / "e" / "deep.mp4"),
                   filename="deep.mp4", size=1, shared_audio="[[1, 0.5]]"))  # fmt: skip
        s.commit()
    return fid, lambda **p: lib_env.client.get(
        "/api/catalogue/heavy", params={"folder_id": fid, "kind": "video", **p}
    )


def test_heavy_returns_only_asked_fields_and_leaves_out_nulls(lib_env, tmp_path):
    (tmp_path / "m").mkdir()
    _, get = _heavy_seed(lib_env, tmp_path / "m")
    resp = get(fields="phash,audio_tracks")
    assert resp.status_code == 200
    rows = resp.json()
    top = next(r for r in rows if "phash" in r)
    assert top["phash"] == str(2**62 + 1)
    assert top["audio_tracks"] == [{"codec": "aac"}]
    assert set(top) == {"id", "phash", "audio_tracks"}
    assert all(set(r) == {"id"} for r in rows if r["id"] != top["id"])


def test_heavy_honours_folder_and_recurse(lib_env, tmp_path):
    (tmp_path / "m" / "d" / "e").mkdir(parents=True)
    _, get = _heavy_seed(lib_env, tmp_path / "m")
    assert len(get(fields="byte_hash", folder="d", recurse="true").json()) == 2
    assert len(get(fields="byte_hash", folder="d", recurse="false").json()) == 1
    assert len(get(fields="byte_hash").json()) == 3
    assert get(fields="byte_hash", folder="../x").status_code == 400


def test_heavy_refuses_unknown_fields_and_folders(lib_env, tmp_path):
    (tmp_path / "m").mkdir()
    fid, get = _heavy_seed(lib_env, tmp_path / "m")
    assert get(fields="path").status_code == 422
    assert get(fields="phash", kind="audio").status_code == 422
    missing = {"folder_id": 999, "kind": "video", "fields": "phash"}
    resp = lib_env.client.get("/api/catalogue/heavy", params=missing)
    assert resp.status_code == 404


def _image(lib_id, path, **values):
    return ImageFile(
        library_id=lib_id, path=str(path), filename=path.name, extension="jpg", size=1, **values
    )


def test_video_rows_sum_up_their_tracks(lib_env, tmp_path):
    fid, libs = _folder(lib_env, tmp_path, ["video"])
    audio = [
        {"codec": "ac3", "channels": 6, "language": "eng"},
        {"codec": "aac", "channels": 2, "language": "fra"},
        {"codec": "aac", "channels": 2, "language": "und"},
    ]
    stored = {
        "both.mkv": (json.dumps(audio), json.dumps([{"language": "ger"}, {"language": None}])),
        "silent.mkv": ("[]", "[]"),
        "old.mkv": (None, None),
        "broken.mkv": ("{", None),
    }
    with lib_env.Session() as s:
        for name, (tracks, subs) in stored.items():
            s.add(File(library_id=libs["video"], path=str(tmp_path / name), filename=name, size=1,
                       audio_tracks=tracks, subtitle_tracks=subs))  # fmt: skip
        s.commit()

    got = lib_env.client.get("/api/catalogue", params={"folder_id": fid}).json()

    names = ("audio_count", "audio_langs", "audio_codecs", "channels", "sub_langs")
    facts = {r["name"]: [r.get(n) for n in names] for r in got}
    assert facts["both.mkv"] == [3, ["", "eng", "fre"], ["aac", "ac3"], 6, ["", "ger"]]
    assert facts["silent.mkv"] == [0, [], [], None, []]
    assert facts["old.mkv"] == facts["broken.mkv"] == [None] * 5


def test_audio_rows_carry_their_channels_and_sample_rate(lib_env, tmp_path):
    fid, libs = _folder(lib_env, tmp_path, ["audio"])
    with lib_env.Session() as s:
        s.add(AudioFile(library_id=libs["audio"], path=str(tmp_path / "a.flac"), size=1,
                        filename="a.flac", channels=1, sample_rate=48000))  # fmt: skip
        s.commit()

    (row,) = lib_env.client.get("/api/catalogue", params={"folder_id": fid}).json()

    assert (row["channels"], row["sample_rate"]) == (1, 48000)


def test_image_rows_carry_state(lib_env, tmp_path):
    root = tmp_path / "m"
    root.mkdir()
    fid, libs = _folder(lib_env, root, ["image"])
    lib = libs["image"]
    with lib_env.Session() as s:
        s.add(_image(lib, root / "ok.jpg", status="scanned", scanned_at=datetime(2026, 1, 2),
                     exif_camera="Cam X"))  # fmt: skip
        s.add(_image(lib, root / "bad.jpg", status="failed", scan_error="cannot read"))
        s.commit()

    got = lib_env.client.get("/api/catalogue", params={"folder_id": fid}).json()

    rows = {r["name"]: r for r in got}
    assert set(rows) == {"ok.jpg", "bad.jpg"}
    assert (rows["ok.jpg"]["status"], rows["ok.jpg"]["scanned"]) == ("scanned", True)
    assert rows["ok.jpg"]["camera"] == "Cam X"
    assert "scan_error" not in rows["ok.jpg"]
    assert (rows["bad.jpg"]["scan_error"], rows["bad.jpg"]["scanned"]) == (True, False)


def test_heavy_image_values(lib_env, tmp_path):
    root = tmp_path / "m"
    (root / "d").mkdir(parents=True)
    fid, libs = _folder(lib_env, root, ["image"])
    lib = libs["image"]
    with lib_env.Session() as s:
        hit = _image(lib, root / "d" / "hit.jpg", phash=2**62 + 1)
        plain = _image(lib, root / "plain.jpg")
        s.add_all([hit, plain])
        s.flush()
        s.add(ImageDetection(image_id=hit.id, label="FACE_FEMALE", confidence=0.9, bbox_json="[]"))
        s.commit()
        hit_id, plain_id = hit.id, plain.id

    def get(**params):
        base = {"folder_id": fid, "kind": "image", "fields": "phash,detections"}
        return lib_env.client.get("/api/catalogue/heavy", params={**base, **params}).json()

    rows = {r["id"]: r for r in get()}

    assert set(rows) == {hit_id, plain_id}
    assert rows[hit_id] == {
        "id": hit_id,
        "phash": str(2**62 + 1),
        "detections": [{"label": "FACE_FEMALE", "confidence": 0.9}],
    }
    assert rows[plain_id] == {"id": plain_id}
    assert [r["id"] for r in get(folder="d", recurse="false")] == [hit_id]
