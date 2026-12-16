"""Images and Originals over the routes: removing, the catalogue and stats side of a restore, and
the Live Photo clip following its photo. The file moves are in test_originals_service.py."""

import json
import os
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.models.image import ImageDetection, ImageFile
from app.models.image_library import ImageLibrary
from app.models.original import Backup
from app.services import live_photo, originals, thumbs
from app.services.library_folders import attach_folder


@pytest.fixture
def env(lib_env, tmp_path, monkeypatch):
    calls: list[tuple] = []
    for name in ("record_removal", "record_restore"):
        monkeypatch.setattr(
            f"app.services.stats.{name}", lambda *a, _n=name: calls.append((_n, *a))
        )
    monkeypatch.setattr("app.services.thumbs.ROOT", str(tmp_path / "thumbs"))
    ids: dict[str, str] = {}

    def exiftool(cmd):
        entries = []
        for arg in cmd[cmd.index("--") + 1 :]:
            entry = {"SourceFile": arg}
            ident = ids.get(os.path.basename(arg))
            if ident:
                group = "Keys" if arg.lower().endswith(".mov") else "Apple"
                entry[f"{group}:ContentIdentifier"] = ident
            entries.append(entry)
        return json.dumps(entries)

    monkeypatch.setattr(live_photo, "_run", exiftool)
    root = tmp_path / "lib"
    root.mkdir()
    with lib_env.Session() as s:
        lib = ImageLibrary(name="L", path=str(root))
        s.add(lib)
        attach_folder(s, lib)
        s.commit()
        lib_id, folder_id = lib.id, lib.folder_id
    monkeypatch.setattr("app.database.SessionLocal", lib_env.Session)  # the watcher's
    # The watcher adds a restored file's row; these files are not real pictures.
    monkeypatch.setattr(
        "app.services.image_analyzer.get_image_metadata",
        lambda p: dict.fromkeys(
            ("width", "height", "exif_date", "exif_gps", "exif_camera", "orientation")
        )
        | {"size": os.path.getsize(p)},
    )

    def add(name, data=b"original"):
        path = root / name
        path.write_bytes(data)
        with lib_env.Session() as s:
            row = ImageFile(
                library_id=lib_id,
                path=str(path),
                filename=name,
                extension=os.path.splitext(name)[1].lstrip(".").lower(),
                size=len(data),
            )
            s.add(row)
            s.commit()
            return row.id

    def live(stem, photo=b"p" * 10, clip=b"m" * 100):
        ids[f"{stem}.HEIC"] = ids[f"{stem}.MOV"] = stem
        (root / f"{stem}.MOV").write_bytes(clip)
        return add(f"{stem}.HEIC", photo)

    def rows():
        with lib_env.Session() as s:
            return sorted(f.filename for f in s.query(ImageFile))

    def records():
        with lib_env.Session() as s:
            return [r.id for r in s.query(Backup).order_by(Backup.id)]

    return SimpleNamespace(
        client=lib_env.client,
        db=lib_env.Session,
        root=root,
        backups=root / "_originals" / "image",
        lib_id=lib_id,
        folder_id=folder_id,
        add=add,
        live=live,
        rows=rows,
        records=records,
        calls=calls,
        ids=ids,
    )


def _remove(env, *ids):
    return env.client.post("/api/images/remove", json={"ids": list(ids)})


def _restore(env, record_id, numbered=False):
    return env.client.post(f"/api/originals/{record_id}/restore", json={"numbered": numbered})


def _listed(env):
    return env.client.get("/api/originals?kind=image").json()["entries"]


def test_removing_keeps_the_file_and_drops_row_thumbnail_and_detections(env, tmp_path):
    a = env.add("a.jpg")
    thumb = Path(thumbs.path_of("image", a))
    thumb.parent.mkdir(parents=True, exist_ok=True)
    thumb.write_bytes(b"t")
    with env.db() as s:
        s.add(ImageDetection(image_id=a, label="X", confidence=0.5))
        s.commit()
    assert _remove(env, a).json() == {"moved": 1}
    assert (env.backups / "a.jpg").read_bytes() == b"original"
    assert env.rows() == [] and not thumb.exists()
    with env.db() as s:
        assert s.query(ImageDetection).count() == 0
    assert env.calls == [("record_removal", "image", 1, 8)]
    [entry] = _listed(env)
    assert (entry["filename"], entry["original_size"], entry["replaced"]) == ("a.jpg", 8, False)


def test_restore_brings_the_row_back_and_refunds(env):
    _remove(env, env.add("a.jpg"))
    env.calls.clear()
    assert _restore(env, env.records()[0]).status_code == 200
    assert env.rows() == ["a.jpg"]
    assert env.records() == [] and not (env.root / "_originals").exists()
    assert env.calls == [("record_restore", "image", 8, None)]


def test_restoring_over_a_made_file_swaps_it_and_its_row(env):
    _remove(env, env.add("IMG_1.heic"))
    env.add("IMG_1.jpg", b"result")
    with env.db() as s:
        originals.set_result(s, s.query(Backup).one(), str(env.root / "IMG_1.jpg"))
    assert _restore(env, env.records()[0]).status_code == 200
    assert env.rows() == ["IMG_1.heic"]
    assert not (env.root / "IMG_1.jpg").exists()


def test_a_taken_name_offers_a_number_and_leaves_the_other_file(env):
    _remove(env, env.add("a.jpg"))
    env.add("a.jpg", b"other")
    res = _restore(env, env.records()[0])
    assert res.status_code == 409
    assert res.json()["detail"] == {"name": "a.jpg", "suggestion": "a (1).jpg"}
    assert _restore(env, env.records()[0], numbered=True).status_code == 200
    assert env.rows() == ["a (1).jpg", "a.jpg"]
    assert (env.root / "a.jpg").read_bytes() == b"other"


def test_a_live_photo_goes_and_comes_back_with_its_clip(env):
    assert _remove(env, env.live("IMG_1")).json() == {"moved": 1}
    assert sorted(os.listdir(env.backups)) == [".plexignore", "IMG_1.HEIC", "IMG_1.MOV"]
    assert env.calls == [("record_removal", "image", 1, 110)]
    env.calls.clear()
    assert _restore(env, env.records()[0]).status_code == 200
    assert (env.root / "IMG_1.MOV").stat().st_size == 100
    assert env.calls == [("record_restore", "image", 110, None)]


def test_a_shared_clip_stays_with_its_sibling(env):
    env.ids.update({"IMG_1.HEIC": "S", "IMG_1.JPG": "S", "IMG_1.MOV": "S"})
    (env.root / "IMG_1.MOV").write_bytes(b"m" * 100)
    heic = env.add("IMG_1.HEIC", b"p" * 10)
    env.add("IMG_1.JPG", b"j" * 5)
    _remove(env, heic)
    assert (env.root / "IMG_1.MOV").exists()
    assert env.calls == [("record_removal", "image", 1, 10)]


def test_remove_keeps_going_when_one_file_will_not_move(env, monkeypatch):
    ids = [env.add(f"p{i}.jpg") for i in range(3)]
    real = originals.shutil.move

    def flaky(src, dst, *a, **k):
        if os.path.basename(src) == "p1.jpg":
            raise OSError("drive vanished")
        return real(src, dst, *a, **k)

    monkeypatch.setattr(originals.shutil, "move", flaky)
    res = _remove(env, *ids)
    assert res.status_code == 500 and "p1.jpg" in res.json()["detail"]
    assert env.rows() == ["p1.jpg"] and len(env.records()) == 2
    assert env.calls == [("record_removal", "image", 2, 16)]


def test_restore_all_adds_every_restored_row(env):
    _remove(env, env.add("a.jpg"), env.add("b.jpg"))
    res = env.client.post("/api/originals/restore-batch?kind=image", json={"ids": env.records()})
    assert res.json() == {"restored": 2, "failed": [], "taken": []}
    assert env.rows() == ["a.jpg", "b.jpg"]


@pytest.mark.parametrize("delete", [False, True])
def test_removing_the_library_keeps_or_deletes_the_originals(env, delete):
    _remove(env, env.live("IMG_1"), env.add("a.jpg"))
    left = env.client.get(f"/api/library-folders/{env.folder_id}/leftovers").json()
    assert left == [
        {"kind": "image", "dir_name": "_originals/image", "count": 3, "total_bytes": 118}
    ]
    query = "?delete_leftovers=true" if delete else ""
    assert env.client.delete(f"/api/library-folders/{env.folder_id}{query}").status_code == 204
    assert (env.root / "_originals").exists() is not delete
    assert len(env.records()) == (0 if delete else 2)


def test_a_thumbnail_is_made_on_view_and_goes_with_a_removed_library(env, tmp_path, monkeypatch):
    from PIL import Image

    monkeypatch.setattr(originals, "THUMBNAIL_DIR", str(tmp_path / "originals-thumbs"))
    monkeypatch.setattr("app.api.originals.SessionLocal", env.db)
    picture = env.root / "a.png"
    a = env.add("a.png")
    Image.new("RGB", (8, 8)).save(picture)
    _remove(env, a)
    [record] = env.records()
    thumb = tmp_path / "originals-thumbs" / f"{record}.jpg"
    assert not thumb.exists()
    assert env.client.get(f"/api/originals/{record}/thumbnail").status_code == 200
    assert thumb.exists()
    env.client.delete(f"/api/library-folders/{env.folder_id}")
    assert not thumb.exists() and env.records() == [record]


def test_a_file_that_is_no_picture_has_no_thumbnail_and_delete_drops_one(env, monkeypatch):
    monkeypatch.setattr("app.api.originals.SessionLocal", env.db)
    _remove(env, env.add("a.jpg"))
    [record] = env.records()
    assert env.client.get(f"/api/originals/{record}/thumbnail").status_code == 404
    assert env.client.get("/api/originals/999999/thumbnail").status_code == 404
