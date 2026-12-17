import os

import pytest

from app.models.original import Backup
from app.services import maintenance, originals


@pytest.fixture
def lib(lib_env, tmp_path, monkeypatch):
    from app.models.download import Download
    from app.models.gallery_download import GalleryDownload

    db = lib_env.Session()  # the shared test database may hold another test's running download
    db.query(Download).delete()
    db.query(GalleryDownload).delete()
    db.commit()
    db.close()
    root = tmp_path / "media"
    root.mkdir()
    resp = lib_env.client.post(
        "/api/library-folders", json={"path": str(root), "kinds": ["video", "image"]}
    )
    assert resp.status_code == 201
    streams: dict[str, set[str] | None] = {}
    monkeypatch.setattr(
        maintenance, "_stream_types", lambda path: streams.get(path.rsplit("/", 1)[-1])
    )
    return lib_env, root, streams


def _touch(path, data=b"x"):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def _names(client):
    return {
        i["name"]: i["kind"]
        for i in client.get("/api/maintenance/download-leftovers").json()["items"]
    }


def test_unfinished_downloads_and_unmerged_pieces_are_listed(lib):
    env, root, streams = lib
    _touch(root / "a" / "Clip-1.f303.webm.part")
    _touch(root / "a" / "Clip-1.f251.webm")
    streams["Clip-1.f251.webm"] = {"audio"}
    _touch(root / "b" / "Other.mp4.ytdl")

    assert _names(env.client) == {
        "Clip-1.f303.webm.part": "partial",
        "Clip-1.f251.webm": "piece",
        "Other.mp4.ytdl": "partial",
    }
    assert env.client.get("/api/maintenance/download-leftovers").json()["total_bytes"] == 3


def test_a_real_file_with_a_piece_like_name_is_never_listed(lib):
    env, root, streams = lib
    _touch(root / "Movie.f1.mkv")
    streams["Movie.f1.mkv"] = {"video", "audio"}
    _touch(root / "Clip.f251.webm")
    streams["Clip.f251.webm"] = {"audio"}
    _touch(root / "Clip.mkv")  # the merged output is there
    _touch(root / "notes.f2.txt")
    _touch(root / ".hidden" / "Old.f3.webm.part")

    assert _names(env.client) == {}


def test_delete_removes_only_what_is_still_a_leftover_inside_a_library(lib, tmp_path):
    env, root, streams = lib
    part = _touch(root / "A.mp4.part")
    keep = _touch(root / "Real.mkv")
    outside = _touch(tmp_path / "elsewhere" / "B.mp4.part")

    resp = env.client.post(
        "/api/maintenance/download-leftovers/delete",
        json={"paths": [str(part), str(keep), str(outside)]},
    )

    body = resp.json()
    assert body["deleted"] == [str(part)]
    assert {f["path"]: f["error"] for f in body["failed"]} == {
        str(keep): "Not a leftover download file any more",
        str(outside): "Not inside a library folder",
    }
    assert not part.exists() and keep.exists() and outside.exists()


def _back_up(env, kind, path):
    with env.Session() as s:
        return originals.back_up(s, kind, str(path)).id


def test_backups_no_library_covers_are_listed_and_cleared_on_confirm(lib, tmp_path):
    env, root, _ = lib
    covered = _back_up(env, "video", _touch(root / "in.mp4", b"1234"))
    gone = _back_up(env, "video", _touch(tmp_path / "removed" / "out.mp4", b"123456"))
    missing = _back_up(env, "video", _touch(tmp_path / "removed" / "lost.mp4"))
    with env.Session() as s:
        record = s.get(Backup, missing)
        os.remove(record.backup_path)

    listing = env.client.get("/api/maintenance/orphan-backups").json()

    assert {i["id"]: i["missing"] for i in listing["items"]} == {gone: False, missing: True}
    assert listing["total_bytes"] == 6
    resp = env.client.post(
        "/api/maintenance/orphan-backups/delete", json={"ids": [gone, missing, covered]}
    )
    assert resp.json() == {"deleted": 2, "freed_bytes": 6, "refused": [covered]}
    with env.Session() as s:
        assert [b.id for b in s.query(Backup)] == [covered]


def test_a_backup_matches_only_a_library_of_its_own_type(lib, tmp_path):
    env, root, _ = lib
    audio = _back_up(env, "audio", _touch(root / "talk.mp3"))

    items = env.client.get("/api/maintenance/orphan-backups").json()["items"]

    assert [i["id"] for i in items] == [audio]


def test_nothing_is_listed_or_deleted_while_a_download_runs(lib):
    from app.models.download import Download

    env, root, _ = lib
    part = _touch(root / "Clip.mp4.part")
    db = env.Session()
    row = Download(url="u", output_dir=str(root), status="running")
    db.add(row)
    db.commit()
    try:
        assert env.client.get("/api/maintenance/download-leftovers").status_code == 409
        resp = env.client.post(
            "/api/maintenance/download-leftovers/delete", json={"paths": [str(part)]}
        )
        assert resp.status_code == 409
        assert part.exists()
    finally:
        db.delete(row)
        db.commit()
        db.close()


def test_deprecations_list_and_delete_only_known_items(client, monkeypatch, tmp_path):
    binary, cache, other = tmp_path / "deno", tmp_path / "cache", tmp_path / "keep"
    binary.write_bytes(b"x" * 10)
    (cache / "gen").mkdir(parents=True)
    (cache / "gen" / "a.js").write_bytes(b"x" * 5)
    other.write_bytes(b"mine")
    monkeypatch.setattr(
        maintenance,
        "DEPRECATED",
        (
            maintenance.Deprecated("deno", "Deno", "r", str(binary)),
            maintenance.Deprecated("deno-cache", "Deno cache", "r", str(cache)),
            maintenance.Deprecated("gone", "Gone", "r", str(tmp_path / "gone")),
        ),
    )

    listed = client.get("/api/maintenance/deprecations").json()
    assert [(i["id"], i["size"]) for i in listed["items"]] == [("deno", 10), ("deno-cache", 5)]

    result = client.post(
        "/api/maintenance/deprecations/delete", json={"ids": ["deno", "deno-cache", str(other)]}
    ).json()
    assert result["deleted"] == ["deno", "deno-cache"]
    assert [f["path"] for f in result["failed"]] == [str(other)]
    assert not binary.exists() and not cache.exists() and other.exists()
