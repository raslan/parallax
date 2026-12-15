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


def test_libraries_made_through_the_per_kind_routes_join_a_folder(lib_env, tmp_path):
    media = tmp_path / "media"
    media.mkdir()
    lib_env.client.post("/api/libraries", json={"name": "V", "path": str(media)})
    lib_env.client.post("/api/image-libraries", json={"path": str(media)})

    folders = lib_env.client.get("/api/library-folders").json()
    assert len(folders) == 1
    assert {lib["kind"] for lib in folders[0]["libraries"]} == {"video", "image"}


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


def test_preview_of_a_missing_folder_is_a_400(lib_env, tmp_path):
    resp = lib_env.client.get("/api/library-folders/preview", params={"path": str(tmp_path / "x")})
    assert resp.status_code == 400
