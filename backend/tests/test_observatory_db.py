import os
import sqlite3

import pytest
from sqlalchemy import inspect, text

from app.database import DATA_DIR, engine
from app.observatory_db import SCHEMA_VERSION, init_observatory_db, obs_engine
from app.services import observatory_keys as ud
from app.services.sqlite_common import make_sqlite_engine


def test_init_is_idempotent_and_keeps_what_is_there(obs_db):
    from app.services import observatory_data as data

    data.set_favorite(obs_db, 1, "a.jpg", True)
    bind = obs_db.get_bind()
    init_observatory_db(bind)
    init_observatory_db(bind)
    assert len(data.favorites(obs_db, 1)) == 1


def test_user_tables_have_no_foreign_keys(obs_db):
    insp = inspect(obs_db.get_bind())
    for t in ("obs_lib_favorite", "obs_lib_alias", "obs_lib_cover", "obs_lib_peaks"):
        assert insp.get_foreign_keys(t) == []


def test_the_old_tables_of_a_current_file_are_left_alone(tmp_path):
    e = make_sqlite_engine(str(tmp_path / "observatory.db"))
    with e.begin() as conn:
        conn.execute(text("CREATE TABLE obs_favorite (root_id INT, rel_path TEXT)"))
        conn.execute(text("INSERT INTO obs_favorite VALUES (1, 'a.jpg')"))
        conn.exec_driver_sql(f"PRAGMA user_version = {SCHEMA_VERSION}")
    init_observatory_db(e)
    with e.connect() as conn:
        assert conn.execute(text("SELECT rel_path FROM obs_favorite")).scalar() == "a.jpg"
        assert "obs_lib_favorite" in inspect(conn).get_table_names()
    e.dispose()


def test_default_engine_targets_data_dir_without_opening_it():
    assert obs_engine.url.database == os.path.join(DATA_DIR, "observatory.db")
    assert obs_engine.url.database != engine.url.database


def test_init_creates_the_file(tmp_path):
    path = tmp_path / "observatory.db"
    e = make_sqlite_engine(str(path))
    init_observatory_db(e)
    assert path.exists()
    with e.connect() as conn:
        assert conn.exec_driver_sql("PRAGMA user_version").scalar() == SCHEMA_VERSION
    e.dispose()


def _old_shape_db(path):
    e = make_sqlite_engine(str(path))
    with e.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE obs_entry (rel_path TEXT PRIMARY KEY, folder TEXT NOT NULL, "
                "name TEXT NOT NULL, kind VARCHAR(16) NOT NULL, size INTEGER NOT NULL, "
                "mtime FLOAT NOT NULL, missing BOOLEAN NOT NULL)"
            )
        )
        conn.execute(text("CREATE INDEX ix_obs_entry_folder ON obs_entry (folder)"))
        conn.execute(
            text("CREATE TABLE obs_favorite (rel_path TEXT PRIMARY KEY, created_at DATETIME)")
        )
        conn.execute(text("CREATE TABLE obs_meta (key VARCHAR(64) PRIMARY KEY, value TEXT)"))
        conn.execute(text("INSERT INTO obs_meta VALUES ('root', '/old')"))
        conn.execute(text("INSERT INTO obs_favorite VALUES ('a/x.jpg', '2026-01-01')"))
    return e


def _old_files(tmp_path):
    return sorted(p.name for p in tmp_path.glob("*.old-*"))


def test_an_old_shape_database_is_moved_aside_with_its_favorites(tmp_path):
    path = tmp_path / "observatory.db"
    e = _old_shape_db(path)
    assert init_observatory_db(e) is True

    assert "obs_lib_favorite" in inspect(e).get_table_names()
    with e.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM obs_lib_favorite")).scalar() == 0
        assert conn.exec_driver_sql("PRAGMA user_version").scalar() == SCHEMA_VERSION
    (old,) = _old_files(tmp_path)
    assert old.startswith("observatory.db.old-")
    kept = sqlite3.connect(tmp_path / old)
    try:
        assert kept.execute("SELECT rel_path FROM obs_favorite").fetchall() == [("a/x.jpg",)]
    finally:
        kept.close()
    init_observatory_db(e)
    assert _old_files(tmp_path) == [old]
    e.dispose()


def test_a_move_aside_never_overwrites_an_earlier_old_file(tmp_path, monkeypatch):
    import time

    monkeypatch.setattr(time, "time", lambda: 1_700_000_000)
    first = tmp_path / "observatory.db.old-1700000000"
    first.write_bytes(b"earlier")
    e = _old_shape_db(tmp_path / "observatory.db")
    init_observatory_db(e)
    assert first.read_bytes() == b"earlier"
    assert _old_files(tmp_path) == [first.name, "observatory.db.old-1700000001"]
    e.dispose()


def test_a_brand_new_empty_file_is_initialised_not_moved(tmp_path):
    e = make_sqlite_engine(str(tmp_path / "observatory.db"))
    init_observatory_db(e)
    assert _old_files(tmp_path) == []
    e2 = make_sqlite_engine(str(tmp_path / "other.db"))
    with e2.begin() as conn:
        conn.execute(text("CREATE TABLE unrelated (id INTEGER)"))
    init_observatory_db(e2)
    assert _old_files(tmp_path) == []
    e.dispose()
    e2.dispose()


def test_a_newer_database_is_left_untouched_and_not_initialised(tmp_path):
    path = tmp_path / "observatory.db"
    e = make_sqlite_engine(str(path))
    with e.begin() as conn:
        conn.execute(text("CREATE TABLE obs_favorite (x INTEGER)"))
        conn.exec_driver_sql(f"PRAGMA user_version = {SCHEMA_VERSION + 1}")

    def dump():
        import sqlite3

        c = sqlite3.connect(path)
        try:
            return list(c.iterdump()), c.execute("PRAGMA user_version").fetchone()
        finally:
            c.close()

    e.dispose()
    before = dump()
    assert init_observatory_db(e) is False
    assert _old_files(tmp_path) == []
    assert "obs_lib_favorite" not in inspect(e).get_table_names()
    with e.connect() as conn:
        assert conn.exec_driver_sql("PRAGMA user_version").scalar() == SCHEMA_VERSION + 1
    e.dispose()
    assert dump() == before


def test_a_newer_database_makes_observatory_routes_503_but_not_the_app(client, monkeypatch):
    from app import observatory_db

    monkeypatch.setattr(observatory_db, "newer_schema", True)
    r = client.get("/api/observatory/data", params={"library": 1})
    assert r.status_code == 503
    assert r.json()["detail"] == "Observatory data was made by a newer version"
    assert client.get("/api/health").status_code == 200


def test_foreign_keys_pragma_on(obs_db):
    assert obs_db.execute(text("PRAGMA foreign_keys")).scalar() == 1


def test_normalize_rel():
    assert ud.normalize_rel("a/b/") == "a/b"
    assert ud.normalize_rel("/") == ""
    assert ud.normalize_rel("") == ""
    assert ud.normalize_rel("/a") == "a"
    assert ud.normalize_rel("é.jpg") == "é.jpg"
    assert ud.normalize_rel("  .hidden ") == "  .hidden "
    assert ud.normalize_rel("a" * 4096) == "a" * 4096
    assert ud.normalize_rel("//") == ""


@pytest.mark.parametrize(
    "bad",
    [
        "../x",
        "a/../b",
        "..",
        ".",
        "a/./b",
        "a//b",
        "a\x00b",
        "a\x1fb",
        "a\\b",
        "é/..",
        "a" * 4097,
    ],
)
def test_normalize_rel_rejects(bad):
    with pytest.raises(ud.InvalidRelPath):
        ud.normalize_rel(bad)
    assert issubclass(ud.InvalidRelPath, ValueError)
