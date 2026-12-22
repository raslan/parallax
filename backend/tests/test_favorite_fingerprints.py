import unicodedata

import pytest
from sqlalchemy import inspect, text
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibFavorite
from app.observatory_db import SCHEMA_VERSION, get_obs_db, init_observatory_db
from app.services import observatory_data as data
from app.services.byte_hash import compute_byte_hash
from app.services.observatory_repath import repath_observatory
from app.services.path_map import PathMap
from app.services.sqlite_common import make_sqlite_engine
from tests.obs_helpers import add_files, add_folder


@pytest.fixture
def stars(fs_db, obs_db, tmp_path, monkeypatch):
    """(obs session, library folder path, library id), with the module sessions pointed at them."""
    root = tmp_path / "lib"
    root.mkdir()
    with fs_db() as main:
        folder = LibraryFolder(path=str(root), name="lib")
        main.add(folder)
        main.commit()
        folder_id = folder.id
    monkeypatch.setattr(data, "SessionLocal", fs_db)
    monkeypatch.setattr(data, "ObsSession", sessionmaker(bind=obs_db.get_bind()))
    return obs_db, root, folder_id


def _print_of(obs, folder_id, rel):
    obs.expire_all()
    row = obs.get(ObsLibFavorite, (folder_id, rel))
    return row.size, row.byte_hash


def test_old_database_gains_columns_and_keeps_stars(tmp_path):
    engine = make_sqlite_engine(str(tmp_path / "observatory.db"))
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE obs_lib_favorite (folder_id INTEGER NOT NULL, rel_path TEXT "
                "NOT NULL, created_at DATETIME NOT NULL, PRIMARY KEY (folder_id, rel_path))"
            )
        )
        conn.execute(
            text(
                "INSERT INTO obs_lib_favorite VALUES (1, 'a.jpg', '2026-01-01'), "
                "(2, 'b/c.jpg', '2026-01-02')"
            )
        )
        conn.exec_driver_sql(f"PRAGMA user_version = {SCHEMA_VERSION}")

    init_observatory_db(engine)
    init_observatory_db(engine)

    assert list(tmp_path.glob("*.old-*")) == []
    columns = {c["name"] for c in inspect(engine).get_columns("obs_lib_favorite")}
    assert {"size", "byte_hash"} <= columns
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT folder_id, rel_path, size, byte_hash FROM obs_lib_favorite ORDER BY 1")
        ).all()
    assert [tuple(r) for r in rows] == [(1, "a.jpg", None, None), (2, "b/c.jpg", None, None)]
    engine.dispose()


def test_starring_records_size_and_hash(lib_env, obs_db, tmp_path, monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, get_obs_db, lambda: obs_db)
    root = tmp_path / "starring"
    root.mkdir()
    (root / "a.jpg").write_bytes(b"picture")
    folder_id = add_folder(lib_env.Session, str(root))
    add_files(lib_env.Session, folder_id, [("a.jpg", "image")])

    body = {"library": folder_id, "path": "a.jpg", "on": True}
    assert lib_env.client.put("/api/observatory/favorites", json=body).status_code == 200

    expected = (7, compute_byte_hash(str(root / "a.jpg")))
    assert _print_of(obs_db, folder_id, "a.jpg") == expected


def test_backfill_fills_old_stars_and_skips_missing(stars):
    obs, root, folder_id = stars
    nfd = unicodedata.normalize("NFD", "é.jpg")
    (root / "a.jpg").write_bytes(b"one")
    (root / nfd).write_bytes(b"two!")
    for rel in ("a.jpg", "é.jpg", "gone.jpg"):
        obs.add(ObsLibFavorite(folder_id=folder_id, rel_path=rel))
    obs.commit()

    assert data.fingerprint_favorites() == 2
    assert _print_of(obs, folder_id, "a.jpg") == (3, compute_byte_hash(str(root / "a.jpg")))
    assert _print_of(obs, folder_id, "é.jpg") == (4, compute_byte_hash(str(root / nfd)))
    assert _print_of(obs, folder_id, "gone.jpg") == (None, None)
    assert data.fingerprint_favorites(folder_id) == 0


def test_edited_file_is_rehashed(stars):
    obs, root, folder_id = stars
    (root / "a.jpg").write_bytes(b"one")
    data.set_favorite(obs, folder_id, "a.jpg", True, str(root / "a.jpg"))
    (root / "a.jpg").write_bytes(b"edited")

    assert data.fingerprint_favorites(folder_id + 1) == 0
    assert data.fingerprint_favorites(folder_id) == 1
    assert _print_of(obs, folder_id, "a.jpg") == (6, compute_byte_hash(str(root / "a.jpg")))

    (root / "a.jpg").unlink()
    assert data.fingerprint_favorites(folder_id) == 0
    assert _print_of(obs, folder_id, "a.jpg")[0] == 6


def test_fingerprinting_never_raises(stars, monkeypatch):
    def broken():
        raise RuntimeError("no database")

    monkeypatch.setattr(data, "SessionLocal", broken)
    assert data.fingerprint_favorites() == 0


@pytest.mark.parametrize("target", ["renamed.jpg", "other/a.jpg"])
def test_repath_keeps_the_fingerprint(obs_db, target):
    obs_db.add(ObsLibFavorite(folder_id=1, rel_path="a.jpg", size=3, byte_hash="abc"))
    obs_db.add(ObsLibFavorite(folder_id=1, rel_path=target))
    obs_db.commit()

    repath_observatory(obs_db, [(1, "/lib")], PathMap(files={"/lib/a.jpg": f"/lib/{target}"}))
    obs_db.commit()

    assert _print_of(obs_db, 1, target) == (3, "abc")
