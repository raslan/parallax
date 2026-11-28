import os

import pytest
from sqlalchemy import inspect, text

from app.database import DATA_DIR, engine
from app.models.observatory import ObsEntry, ObsFavorite, ObsFolderAlias, ObsFolderCover
from app.observatory_db import SCHEMA_VERSION, init_observatory_db, obs_engine
from app.services import observatory_roots as roots
from app.services import observatory_user_data as ud
from app.services.observatory_keys import name_key
from app.services.sqlite_common import make_sqlite_engine


@pytest.fixture
def rid(obs_db, tmp_path):
    """The id of one root, for the tests that need only one."""
    return roots.add_root(obs_db, str(tmp_path / "media")).id


def _entry(rid, rel, kind="photo", missing=False):
    folder, _, name = rel.rpartition("/")
    return ObsEntry(
        root_id=rid,
        rel_path=rel,
        folder=folder,
        name=name,
        name_key=name_key(name),
        kind=kind,
        size=1,
        mtime=1.0,
        missing=missing,
    )


def test_favorite_survives_entry_rebuild(obs_db, rid):
    obs_db.add(_entry(rid, "a/x.jpg"))
    obs_db.commit()
    ud.set_favorite(obs_db, rid, "a/x.jpg", True)

    obs_db.query(ObsEntry).delete()
    obs_db.commit()
    obs_db.add(_entry(rid, "a/x.jpg"))
    obs_db.commit()

    rows = ud.list_favorites(obs_db, rid)
    assert [(r.rel_path, r.missing) for r in rows] == [("a/x.jpg", False)]


def test_favorite_without_entry_is_missing(obs_db, rid):
    ud.set_favorite(obs_db, rid, "gone/y.jpg", True)
    rows = ud.list_favorites(obs_db, rid)
    assert len(rows) == 1 and rows[0].missing and rows[0].entry is None


def test_favorite_on_missing_entry_is_missing(obs_db, rid):
    obs_db.add(_entry(rid, "a/x.jpg", missing=True))
    obs_db.commit()
    ud.set_favorite(obs_db, rid, "a/x.jpg", True)
    assert ud.list_favorites(obs_db, rid)[0].missing is True


def test_set_favorite_idempotent(obs_db, rid):
    ud.set_favorite(obs_db, rid, "a.jpg", True)
    ud.set_favorite(obs_db, rid, "a.jpg", True)
    assert obs_db.query(ObsFavorite).count() == 1
    ud.set_favorite(obs_db, rid, "a.jpg", False)
    ud.set_favorite(obs_db, rid, "a.jpg", False)
    ud.set_favorite(obs_db, rid, "never.jpg", False)
    assert obs_db.query(ObsFavorite).count() == 0


def test_list_favorites_filters_by_kind(obs_db, rid):
    obs_db.add_all([_entry(rid, "p.jpg", "photo"), _entry(rid, "v.mp4", "video")])
    obs_db.commit()
    for rel in ("p.jpg", "v.mp4", "orphan.jpg"):
        ud.set_favorite(obs_db, rid, rel, True)
    assert [r.rel_path for r in ud.list_favorites(obs_db, rid, kind="video")] == ["v.mp4"]
    assert [r.rel_path for r in ud.list_favorites(obs_db, rid, kind="photo")] == ["p.jpg"]
    assert {r.rel_path for r in ud.list_favorites(obs_db, rid)} == {
        "p.jpg",
        "v.mp4",
        "orphan.jpg",
    }


def test_alias_set_replace_and_clear(obs_db, rid):
    ud.set_alias(obs_db, rid, "trips", "  Summer ")
    assert obs_db.get(ObsFolderAlias, (rid, "trips")).name == "  Summer "  # stored as given
    ud.set_alias(obs_db, rid, "trips", "Winter")
    assert obs_db.query(ObsFolderAlias).count() == 1
    ud.set_alias(obs_db, rid, "trips", None)
    assert obs_db.query(ObsFolderAlias).count() == 0
    ud.set_alias(obs_db, rid, "x", "Name")
    ud.set_alias(obs_db, rid, "x", "   ")  # blank clears like None
    assert obs_db.query(ObsFolderAlias).count() == 0
    ud.set_alias(obs_db, rid, "absent", None)  # no error


def test_cover_set_update_and_clear(obs_db, rid):
    ud.set_cover(obs_db, rid, "trips", "trips/a.jpg", "#aabbcc")
    row = obs_db.get(ObsFolderCover, (rid, "trips"))
    assert (row.cover_rel_path, row.color) == ("trips/a.jpg", "#aabbcc")
    ud.set_cover(obs_db, rid, "trips", None, "#112233")
    obs_db.expire_all()
    row = obs_db.get(ObsFolderCover, (rid, "trips"))
    assert (row.cover_rel_path, row.color) == (None, "#112233")
    ud.set_cover(obs_db, rid, "trips", None, None)
    assert obs_db.query(ObsFolderCover).count() == 0
    ud.set_cover(obs_db, rid, "absent", None, None)


def test_two_roots_keep_separate_favorites_aliases_and_covers(obs_db, tmp_path):
    a = roots.add_root(obs_db, str(tmp_path / "a")).id
    b = roots.add_root(obs_db, str(tmp_path / "b")).id
    for root in (a, b):
        obs_db.add(_entry(root, "2023/Japan/x.jpg"))
    obs_db.commit()

    ud.set_favorite(obs_db, a, "2023/Japan/x.jpg", True)
    ud.set_alias(obs_db, a, "2023/Japan", "Trip")
    ud.set_cover(obs_db, a, "2023/Japan", "2023/Japan/x.jpg", "#fff")

    assert [r.rel_path for r in ud.list_favorites(obs_db, a)] == ["2023/Japan/x.jpg"]
    assert ud.list_favorites(obs_db, b) == []
    assert obs_db.get(ObsFolderAlias, (b, "2023/Japan")) is None
    assert obs_db.get(ObsFolderCover, (b, "2023/Japan")) is None

    ud.set_favorite(obs_db, b, "2023/Japan/x.jpg", True)
    ud.set_favorite(obs_db, a, "2023/Japan/x.jpg", False)  # unstarring in A leaves B's star
    assert ud.list_favorites(obs_db, a) == []
    assert [r.rel_path for r in ud.list_favorites(obs_db, b)] == ["2023/Japan/x.jpg"]


def test_init_is_idempotent(obs_db, rid):
    ud.set_favorite(obs_db, rid, "a.jpg", True)
    bind = obs_db.get_bind()
    init_observatory_db(bind)
    init_observatory_db(bind)
    assert obs_db.query(ObsFavorite).count() == 1


def test_user_tables_have_no_foreign_keys(obs_db):
    insp = inspect(obs_db.get_bind())
    for t in ("obs_favorite", "obs_folder_alias", "obs_folder_cover"):
        assert insp.get_foreign_keys(t) == []


def test_derived_tables_cascade_from_the_root(obs_db):
    insp = inspect(obs_db.get_bind())
    for t in ("obs_entry", "obs_peaks"):
        (fk,) = insp.get_foreign_keys(t)
        assert fk["referred_table"] == "obs_root"
        assert fk["constrained_columns"] == ["root_id"]
        assert fk["options"].get("ondelete") == "CASCADE"


def test_default_engine_targets_data_dir_without_opening_it():
    assert obs_engine.url.database == os.path.join(DATA_DIR, "observatory.db")
    assert obs_engine.url.database != engine.url.database


def test_engines_are_independent(obs_db, tmp_path):
    other = make_sqlite_engine(str(tmp_path / "main.db"))
    with other.begin() as conn:
        conn.execute(text("CREATE TABLE libraries (id INTEGER PRIMARY KEY)"))
    obs_tables = set(inspect(obs_db.get_bind()).get_table_names())
    other_tables = set(inspect(other).get_table_names())
    assert "obs_favorite" in obs_tables and "obs_favorite" not in other_tables
    assert "libraries" in other_tables and "libraries" not in obs_tables
    other.dispose()


def test_init_creates_the_file(tmp_path):
    path = tmp_path / "observatory.db"
    e = make_sqlite_engine(str(path))
    init_observatory_db(e)
    assert path.exists()
    with e.connect() as conn:
        assert conn.exec_driver_sql("PRAGMA user_version").scalar() == SCHEMA_VERSION
    e.dispose()


def test_column_guard_adds_missing_column_once(tmp_path):
    e = make_sqlite_engine(str(tmp_path / "old.db"))
    with e.begin() as conn:  # an old-shape table, missing the guarded column
        conn.execute(text("CREATE TABLE obs_meta (key VARCHAR(64) PRIMARY KEY, value TEXT)"))
        conn.exec_driver_sql(f"PRAGMA user_version = {SCHEMA_VERSION}")  # not a stale file
    guards = [("obs_meta", "note", "TEXT"), ("obs_meta", "extra", "INTEGER DEFAULT 0")]
    init_observatory_db(e, guards)
    cols = {c["name"] for c in inspect(e).get_columns("obs_meta")}
    assert {"note", "extra"} <= cols
    init_observatory_db(e, guards)  # second run is a no-op, not a duplicate-column error
    assert {c["name"] for c in inspect(e).get_columns("obs_meta")} == cols
    e.dispose()


def _old_shape_db(path):
    """A single-root (version 0) database holding one favorite; returns its engine."""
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
    import sqlite3

    path = tmp_path / "observatory.db"
    e = _old_shape_db(path)
    assert init_observatory_db(e) is True

    insp = inspect(e)
    assert "obs_root" in insp.get_table_names()
    assert "root_id" in {c["name"] for c in insp.get_columns("obs_entry")}
    with e.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM obs_favorite")).scalar() == 0
        assert conn.exec_driver_sql("PRAGMA user_version").scalar() == SCHEMA_VERSION
    (old,) = _old_files(tmp_path)
    assert old.startswith("observatory.db.old-")
    kept = sqlite3.connect(tmp_path / old)
    try:
        assert kept.execute("SELECT rel_path FROM obs_favorite").fetchall() == [("a/x.jpg",)]
        assert kept.execute("SELECT value FROM obs_meta").fetchall() == [("/old",)]
    finally:
        kept.close()

    init_observatory_db(e)  # a second start is a no-op: nothing more is moved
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
    # an existing empty file with no observatory tables is not "reset" either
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

    def dump():  # the content, not the header counter a WAL checkpoint bumps on close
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
    assert "obs_root" not in inspect(e).get_table_names()
    with e.connect() as conn:
        assert conn.exec_driver_sql("PRAGMA user_version").scalar() == SCHEMA_VERSION + 1
    e.dispose()
    assert dump() == before


def test_a_newer_database_makes_observatory_routes_503_but_not_the_app(client, monkeypatch):
    from app import observatory_db

    monkeypatch.setattr(observatory_db, "newer_schema", True)
    r = client.get("/api/observatory/roots")
    assert r.status_code == 503
    assert r.json()["detail"] == "Observatory data was made by a newer version"
    assert client.get("/api/health").status_code == 200


def test_normalize_rel():
    assert ud.normalize_rel("a/b/") == "a/b"
    assert ud.normalize_rel("/") == ""
    assert ud.normalize_rel("") == ""
    assert ud.normalize_rel("/a") == "a"
    assert ud.normalize_rel("é.jpg") == "é.jpg"  # NFD -> NFC
    assert ud.normalize_rel("  .hidden ") == "  .hidden "  # real names allowed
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


def test_writers_share_the_key_rule(obs_db, rid):
    ud.set_favorite(obs_db, rid, "é.jpg", True)
    ud.set_favorite(obs_db, rid, "é.jpg", True)  # same key, so still one row
    ud.set_alias(obs_db, rid, "/trips/", "T")
    ud.set_cover(obs_db, rid, "/", "/x.jpg", None)
    assert [r.rel_path for r in ud.list_favorites(obs_db, rid)] == ["é.jpg"]
    assert obs_db.get(ObsFolderAlias, (rid, "trips")).name == "T"
    assert obs_db.get(ObsFolderCover, (rid, "")).cover_rel_path == "x.jpg"


def test_foreign_keys_pragma_on(obs_db):
    assert obs_db.execute(text("PRAGMA foreign_keys")).scalar() == 1


def test_an_older_roots_table_gets_permanent_ids_and_loses_nothing(tmp_path):
    from app.models.observatory import ObsFavorite, ObsRoot

    path = tmp_path / "old-roots.db"
    e = make_sqlite_engine(str(path))
    init_observatory_db(e)
    with e.begin() as conn:  # rebuild obs_root the way an older build made it: no AUTOINCREMENT
        conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
        conn.exec_driver_sql("ALTER TABLE obs_root RENAME TO obs_root_aut")
        conn.exec_driver_sql(
            "CREATE TABLE obs_root (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, "
            "name TEXT NOT NULL, position INTEGER NOT NULL, last_scan_at VARCHAR(32), "
            "last_scan_status VARCHAR(16), removed_at VARCHAR(32), audio_start TEXT)"
        )
        conn.exec_driver_sql("DROP TABLE obs_root_aut")
        conn.exec_driver_sql(
            "INSERT INTO obs_root (id, path, name, position) VALUES (7, '/a', 'A', 0)"
        )
        conn.exec_driver_sql(
            "INSERT INTO obs_favorite (root_id, rel_path, created_at) "
            "VALUES (7, 'x.jpg', '2026-01-01')"
        )
    e.dispose()

    e = make_sqlite_engine(str(path))
    init_observatory_db(e)
    init_observatory_db(e)  # a second start changes nothing
    from sqlalchemy.orm import sessionmaker

    db = sessionmaker(bind=e)()
    assert [(r.id, r.name) for r in db.query(ObsRoot)] == [(7, "A")]
    assert db.query(ObsFavorite).count() == 1  # the swap did not cascade anything away
    db.delete(db.get(ObsRoot, 7))
    db.commit()
    db.add(ObsRoot(path="/b", name="B", position=0))
    db.commit()
    assert db.query(ObsRoot).one().id == 8  # the removed library's id is not handed out again
    db.close()
    e.dispose()
