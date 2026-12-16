from datetime import datetime

import pytest


def _add(env, path, kinds, **extra):
    body = {"path": str(path), "kinds": kinds, **extra}
    return env.client.post("/api/library-folders", json=body)


def test_two_kinds_make_two_libraries_and_one_folder(lib_env, tmp_path):
    media = tmp_path / "media"
    media.mkdir()

    resp = _add(lib_env, media, ["video", "audio"])

    assert resp.status_code == 201
    body = resp.json()
    assert body["name"] == "media"
    assert {(lib["kind"]) for lib in body["libraries"]} == {"video", "audio"}
    assert len(lib_env.client.get("/api/library-folders").json()) == 1
    assert len(lib_env.client.get("/api/libraries").json()) == 1
    assert len(lib_env.client.get("/api/audio-libraries").json()) == 1
    assert lib_env.client.get("/api/image-libraries").json() == []
    assert [e[:2] for e in lib_env.events] == [("watch", "video"), ("watch", "audio")]


def test_adding_a_missing_kind_later_joins_the_same_folder(lib_env, tmp_path):
    media = tmp_path / "media"
    media.mkdir()
    _add(lib_env, media, ["video"])

    resp = _add(lib_env, media, ["image"])

    assert resp.status_code == 201
    folders = lib_env.client.get("/api/library-folders").json()
    assert len(folders) == 1
    assert {lib["kind"] for lib in folders[0]["libraries"]} == {"video", "image"}


def test_a_folder_inside_a_library_of_a_ticked_kind_is_refused(lib_env, tmp_path):
    media = tmp_path / "media"
    inner = media / "inner"
    inner.mkdir(parents=True)
    _add(lib_env, media, ["video"], name="Movies")

    resp = _add(lib_env, inner, ["video"])

    assert resp.status_code == 409
    assert "Movies" in resp.json()["detail"]
    assert "Browse it from that library" in resp.json()["detail"]
    assert len(lib_env.client.get("/api/libraries").json()) == 1


def test_a_refused_kind_creates_nothing_for_the_other_kinds(lib_env, tmp_path):
    media = tmp_path / "media"
    inner = media / "inner"
    inner.mkdir(parents=True)
    _add(lib_env, media, ["video"])

    resp = _add(lib_env, inner, ["audio", "video"])

    assert resp.status_code == 409
    assert lib_env.client.get("/api/audio-libraries").json() == []


def test_a_folder_inside_a_library_of_another_kind_is_allowed(lib_env, tmp_path):
    media = tmp_path / "media"
    inner = media / "inner"
    inner.mkdir(parents=True)
    _add(lib_env, media, ["video"])

    assert _add(lib_env, inner, ["audio"]).status_code == 201


def test_a_missing_path_is_a_400(lib_env, tmp_path):
    assert _add(lib_env, tmp_path / "nope", ["video"]).status_code == 400


def test_patch_renames_and_validates_the_base_folders(lib_env, tmp_path):
    media = tmp_path / "media"
    (media / "gallery").mkdir(parents=True)
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    folder_id = _add(lib_env, media, ["video"]).json()["id"]
    url = f"/api/library-folders/{folder_id}"

    ok = lib_env.client.patch(
        url, json={"name": "Downloads", "obs_media_start": str(media / "gallery")}
    )
    assert ok.status_code == 200
    assert ok.json()["name"] == "Downloads"
    assert ok.json()["obs_media_start"] == str(media / "gallery")

    outside = lib_env.client.patch(url, json={"obs_audio_start": str(elsewhere)})
    assert outside.status_code == 400

    cleared = lib_env.client.patch(url, json={"obs_media_start": ""})
    assert cleared.json()["obs_media_start"] is None
    assert lib_env.client.patch(url, json={"name": " "}).status_code == 400
    assert lib_env.client.patch("/api/library-folders/9999", json={}).status_code == 404


def test_preview_counts_each_kind_like_the_scanners_do(lib_env, tmp_path):
    for name in ["a.mp4", "b.mkv", "sub/c.mp3", "sub/d.jpg", "sub/e.png", "f.txt", ".hidden.mp4"]:
        path = tmp_path / name
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(b"x")
    (tmp_path / "_originals").mkdir()
    (tmp_path / "_originals" / "old.mp4").write_bytes(b"x")

    resp = lib_env.client.get("/api/library-folders/preview", params={"path": str(tmp_path)})

    assert resp.status_code == 200
    assert resp.json() == {"video": 2, "image": 2, "audio": 1}


def test_preview_skips_image_folders_the_image_scan_skips(lib_env, tmp_path):
    (tmp_path / "_drafts").mkdir()
    (tmp_path / "_drafts" / "a.jpg").write_bytes(b"x")
    (tmp_path / "_drafts" / "b.mp4").write_bytes(b"x")
    (tmp_path / "keep.jpg").write_bytes(b"x")

    resp = lib_env.client.get("/api/library-folders/preview", params={"path": str(tmp_path)})

    assert resp.json() == {"video": 1, "image": 1, "audio": 0}


def test_preview_of_a_missing_folder_is_a_400(lib_env, tmp_path):
    resp = lib_env.client.get("/api/library-folders/preview", params={"path": str(tmp_path / "x")})
    assert resp.status_code == 400


def _folder_with_kinds(env, tmp_path, kinds):
    media = tmp_path / "media"
    media.mkdir(exist_ok=True)
    return media, _add(env, media, kinds).json()


def test_removing_a_folder_deletes_its_libraries_and_the_media_stays(lib_env, tmp_path):
    media, folder = _folder_with_kinds(lib_env, tmp_path, ["video", "audio"])
    (media / "a.mp4").write_bytes(b"x")

    resp = lib_env.client.delete(f"/api/library-folders/{folder['id']}")

    assert resp.status_code == 204
    assert lib_env.client.get("/api/library-folders").json() == []
    assert lib_env.client.get("/api/library-folders", params={"removed": True}).json() == []
    assert lib_env.client.get("/api/libraries").json() == []
    assert lib_env.client.get("/api/audio-libraries").json() == []
    assert (media / "a.mp4").exists()
    assert {e[:2] for e in lib_env.events if e[0] == "unwatch"} == {
        ("unwatch", "video"),
        ("unwatch", "audio"),
    }


def test_a_kept_folder_waits_in_removed_and_restore_brings_back_its_types(lib_env, tmp_path):
    _media, folder = _folder_with_kinds(lib_env, tmp_path, ["video", "image"])
    lib_env.client.patch(f"/api/library-folders/{folder['id']}", json={"name": "Holidays"})

    lib_env.client.delete(f"/api/library-folders/{folder['id']}", params={"keep": True})

    assert lib_env.client.get("/api/library-folders").json() == []
    removed = lib_env.client.get("/api/library-folders", params={"removed": True}).json()
    assert [(f["name"], f["removed_kinds"], f["libraries"]) for f in removed] == [
        ("Holidays", ["video", "image"], [])
    ]
    assert lib_env.client.patch(f"/api/library-folders/{folder['id']}", json={}).status_code == 404

    back = lib_env.client.post(f"/api/library-folders/{folder['id']}/restore")

    assert back.status_code == 200
    assert {lib["kind"] for lib in back.json()["libraries"]} == {"video", "image"}
    assert back.json()["name"] == "Holidays"
    assert lib_env.client.get("/api/library-folders", params={"removed": True}).json() == []


def test_restoring_a_folder_with_no_media_left_is_refused(lib_env, tmp_path):
    from app.models.library_folder import LibraryFolder

    _media, folder = _folder_with_kinds(lib_env, tmp_path, ["video"])
    lib_env.client.delete(f"/api/library-folders/{folder['id']}", params={"keep": True})
    with lib_env.Session() as db:
        db.get(LibraryFolder, folder["id"]).removed_kinds = None
        db.commit()

    resp = lib_env.client.post(f"/api/library-folders/{folder['id']}/restore")

    assert resp.status_code == 400
    assert len(lib_env.client.get("/api/library-folders", params={"removed": True}).json()) == 1


def test_adding_a_kept_path_again_revives_the_same_folder(lib_env, tmp_path):
    media, folder = _folder_with_kinds(lib_env, tmp_path, ["video"])
    lib_env.client.delete(f"/api/library-folders/{folder['id']}", params={"keep": True})

    again = _add(lib_env, media, ["audio"])

    assert again.status_code == 201
    assert again.json()["id"] == folder["id"]
    assert lib_env.client.get("/api/library-folders", params={"removed": True}).json() == []


def test_forgetting_a_kept_folder_removes_it_and_a_live_one_is_refused(lib_env, tmp_path):
    _media, folder = _folder_with_kinds(lib_env, tmp_path, ["video"])
    url = f"/api/library-folders/{folder['id']}/data"

    assert lib_env.client.delete(url).status_code == 409
    lib_env.client.delete(f"/api/library-folders/{folder['id']}", params={"keep": True})
    assert lib_env.client.delete(url).status_code == 204
    assert lib_env.client.get("/api/library-folders", params={"removed": True}).json() == []
    assert lib_env.client.post(f"/api/library-folders/{folder['id']}/restore").status_code == 404


def test_leftovers_list_only_the_kinds_that_have_originals(lib_env, tmp_path):
    media, folder = _folder_with_kinds(lib_env, tmp_path, ["video", "audio"])
    url = f"/api/library-folders/{folder['id']}/leftovers"
    assert lib_env.client.get(url).json() == []

    backups = media / "_originals" / "video"
    backups.mkdir(parents=True)
    (backups / "old.mp4").write_bytes(b"12345")

    found = lib_env.client.get(url).json()
    assert [(f["kind"], f["count"], f["total_bytes"]) for f in found] == [("video", 1, 5)]

    lib_env.client.delete(f"/api/library-folders/{folder['id']}", params={"delete_leftovers": True})
    assert not (backups / "old.mp4").exists()


def _video_row(env, library_id, path, **cols):
    from app.models.file import File

    s = env.Session()
    row = File(library_id=library_id, path=str(path), filename=path.name, **cols)
    s.add(row)
    s.commit()
    row_id = row.id
    s.close()
    return row_id


def _video_cols(env, row_id, *names):
    from app.models.file import File

    s = env.Session()
    row = s.get(File, row_id)
    got = {n: getattr(row, n) for n in names}
    s.close()
    return got


def test_deleting_a_measurement_clears_it_only_for_the_folder_in_scope(lib_env, tmp_path):
    media, folder = _folder_with_kinds(lib_env, tmp_path, ["video"])
    (media / "a").mkdir()
    (media / "b").mkdir()
    lib_id = folder["libraries"][0]["id"]
    in_a = _video_row(lib_env, lib_id, media / "a" / "1.mp4", phash=7, byte_hash="x")
    in_b = _video_row(lib_env, lib_id, media / "b" / "2.mp4", phash=9, byte_hash="y")

    resp = lib_env.client.delete(
        f"/api/library-folders/{folder['id']}/measurements/phash",
        params={"kind": "video", "folder": "a", "recurse": True},
    )

    assert resp.status_code == 204
    assert _video_cols(lib_env, in_a, "phash", "byte_hash") == {"phash": None, "byte_hash": "x"}
    assert _video_cols(lib_env, in_b, "phash", "byte_hash") == {"phash": 9, "byte_hash": "y"}

    lib_env.client.delete(
        f"/api/library-folders/{folder['id']}/measurements/phash", params={"kind": "video"}
    )
    assert _video_cols(lib_env, in_b, "phash") == {"phash": None}


def test_deleting_image_detections_clears_the_marker_and_the_found_labels(lib_env, tmp_path):
    from app.models.image import ImageDetection, ImageFile

    media, folder = _folder_with_kinds(lib_env, tmp_path, ["image"])
    lib_id = folder["libraries"][0]["id"]
    s = lib_env.Session()
    img = ImageFile(
        library_id=lib_id, path=str(media / "p.jpg"), filename="p.jpg", extension=".jpg", size=1
    )
    img.content_scanned_at = datetime(2026, 1, 1)
    s.add(img)
    s.flush()
    s.add(ImageDetection(image_id=img.id, label="face", confidence=0.9))
    s.commit()
    s.close()

    resp = lib_env.client.delete(
        f"/api/library-folders/{folder['id']}/measurements/detections", params={"kind": "image"}
    )

    assert resp.status_code == 204
    s = lib_env.Session()
    assert s.query(ImageDetection).count() == 0
    assert s.query(ImageFile).one().content_scanned_at is None
    s.close()


def test_a_measurement_the_kind_does_not_have_or_a_busy_library_is_refused(lib_env, tmp_path):
    from app.models.job import Job, JobStatus, JobType

    _media, folder = _folder_with_kinds(lib_env, tmp_path, ["video"])
    url = f"/api/library-folders/{folder['id']}/measurements"

    assert lib_env.client.delete(f"{url}/detections", params={"kind": "video"}).status_code == 404
    assert lib_env.client.delete(f"{url}/phash", params={"kind": "audio"}).status_code == 404
    assert (
        lib_env.client.delete(f"{url}/phash", params={"kind": "video", "folder": "/x"}).status_code
        == 400
    )
    s = lib_env.Session()
    s.add(
        Job(
            type=JobType.DUPLICATES,
            status=JobStatus.RUNNING,
            library_id=folder["libraries"][0]["id"],
        )
    )
    s.commit()
    s.close()
    assert lib_env.client.delete(f"{url}/phash", params={"kind": "video"}).status_code == 409


@pytest.mark.parametrize("kind", ["video", "image", "audio"])
def test_a_folder_that_meets_a_library_of_its_kind_is_refused_however_it_is_spelled(
    lib_env, tmp_path, kind
):
    outer = tmp_path / "media"
    (outer / "inner").mkdir(parents=True)
    (tmp_path / "media2").mkdir()
    assert _add(lib_env, outer, [kind]).status_code == 201

    for path in (str(outer) + "/", str(outer) + "/.", outer / "inner", tmp_path):
        resp = _add(lib_env, path, [kind])
        assert resp.status_code == 409, path
        assert "overlaps" in resp.json()["detail"]
    assert _add(lib_env, tmp_path / "media2", [kind]).status_code == 201


def test_observatory_data_is_kept_with_the_folder_and_forgotten_with_it(lib_env, tmp_path):
    from app.observatory_db import ObsSession
    from app.services import observatory_data as data

    _media, folder = _folder_with_kinds(lib_env, tmp_path, ["image"])
    fid = folder["id"]
    with ObsSession() as obs:
        data.forget(fid)
        data.set_favorite(obs, fid, "a.jpg", True)
        data.set_alias(obs, fid, "a", "Alpha")

    def kept():
        with ObsSession() as obs:
            return len(data.favorites(obs, fid)), data.aliases(obs, fid)

    lib_env.client.delete(f"/api/library-folders/{fid}", params={"keep": True})
    assert kept() == (1, {"a": "Alpha"})

    lib_env.client.delete(f"/api/library-folders/{fid}/data")
    assert kept() == (0, {})
