import os

import pytest
from sqlalchemy import inspect, text

from app.database import DATA_DIR, engine
from app.models.observatory import ObsEntry, ObsFavorite, ObsFolderAlias, ObsFolderCover
from app.observatory_db import init_observatory_db, obs_engine
from app.services import observatory_user_data as ud
from app.services.sqlite_common import make_sqlite_engine


def _entry(rel, kind="photo", missing=False):
    folder, _, name = rel.rpartition("/")
    return ObsEntry(
        rel_path=rel, folder=folder, name=name, kind=kind, size=1, mtime=1.0, missing=missing
    )


def test_favorite_survives_entry_rebuild(obs_db):
    obs_db.add(_entry("a/x.jpg"))
    obs_db.commit()
    ud.set_favorite(obs_db, "a/x.jpg", True)

    obs_db.query(ObsEntry).delete()
    obs_db.commit()
    obs_db.add(_entry("a/x.jpg"))
    obs_db.commit()

    rows = ud.list_favorites(obs_db)
    assert [(r.rel_path, r.missing) for r in rows] == [("a/x.jpg", False)]


def test_favorite_without_entry_is_missing(obs_db):
    ud.set_favorite(obs_db, "gone/y.jpg", True)
    rows = ud.list_favorites(obs_db)
    assert len(rows) == 1 and rows[0].missing and rows[0].entry is None


def test_favorite_on_missing_entry_is_missing(obs_db):
    obs_db.add(_entry("a/x.jpg", missing=True))
    obs_db.commit()
    ud.set_favorite(obs_db, "a/x.jpg", True)
    assert ud.list_favorites(obs_db)[0].missing is True


def test_set_favorite_idempotent(obs_db):
    ud.set_favorite(obs_db, "a.jpg", True)
    ud.set_favorite(obs_db, "a.jpg", True)
    assert obs_db.query(ObsFavorite).count() == 1
    ud.set_favorite(obs_db, "a.jpg", False)
    ud.set_favorite(obs_db, "a.jpg", False)
    ud.set_favorite(obs_db, "never.jpg", False)
    assert obs_db.query(ObsFavorite).count() == 0


def test_list_favorites_filters_by_kind(obs_db):
    obs_db.add_all([_entry("p.jpg", "photo"), _entry("v.mp4", "video")])
    obs_db.commit()
    for rel in ("p.jpg", "v.mp4", "orphan.jpg"):
        ud.set_favorite(obs_db, rel, True)
    assert [r.rel_path for r in ud.list_favorites(obs_db, kind="video")] == ["v.mp4"]
    assert [r.rel_path for r in ud.list_favorites(obs_db, kind="photo")] == ["p.jpg"]
    assert {r.rel_path for r in ud.list_favorites(obs_db)} == {"p.jpg", "v.mp4", "orphan.jpg"}


def test_alias_set_replace_and_clear(obs_db):
    ud.set_alias(obs_db, "trips", "  Summer ")
    assert obs_db.get(ObsFolderAlias, "trips").name == "  Summer "  # stored as given
    ud.set_alias(obs_db, "trips", "Winter")
    assert obs_db.query(ObsFolderAlias).count() == 1
    ud.set_alias(obs_db, "trips", None)
    assert obs_db.query(ObsFolderAlias).count() == 0
    ud.set_alias(obs_db, "x", "Name")
    ud.set_alias(obs_db, "x", "   ")  # blank clears like None
    assert obs_db.query(ObsFolderAlias).count() == 0
    ud.set_alias(obs_db, "absent", None)  # no error


def test_cover_set_update_and_clear(obs_db):
    ud.set_cover(obs_db, "trips", "trips/a.jpg", "#aabbcc")
    row = obs_db.get(ObsFolderCover, "trips")
    assert (row.cover_rel_path, row.color) == ("trips/a.jpg", "#aabbcc")
    ud.set_cover(obs_db, "trips", None, "#112233")
    obs_db.expire_all()
    row = obs_db.get(ObsFolderCover, "trips")
    assert (row.cover_rel_path, row.color) == (None, "#112233")
    ud.set_cover(obs_db, "trips", None, None)
    assert obs_db.query(ObsFolderCover).count() == 0
    ud.set_cover(obs_db, "absent", None, None)


def test_init_is_idempotent(obs_db):
    ud.set_favorite(obs_db, "a.jpg", True)
    bind = obs_db.get_bind()
    init_observatory_db(bind)
    init_observatory_db(bind)
    assert obs_db.query(ObsFavorite).count() == 1


def test_user_tables_have_no_foreign_keys(obs_db):
    insp = inspect(obs_db.get_bind())
    for t in ("obs_favorite", "obs_folder_alias", "obs_folder_cover"):
        assert insp.get_foreign_keys(t) == []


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
    e.dispose()


def test_column_guard_adds_missing_column_once(tmp_path):
    e = make_sqlite_engine(str(tmp_path / "old.db"))
    with e.begin() as conn:  # an old-shape table, missing the guarded column
        conn.execute(text("CREATE TABLE obs_meta (key VARCHAR(64) PRIMARY KEY, value TEXT)"))
    guards = [("obs_meta", "note", "TEXT"), ("obs_meta", "extra", "INTEGER DEFAULT 0")]
    init_observatory_db(e, guards)
    cols = {c["name"] for c in inspect(e).get_columns("obs_meta")}
    assert {"note", "extra"} <= cols
    init_observatory_db(e, guards)  # second run is a no-op, not a duplicate-column error
    assert {c["name"] for c in inspect(e).get_columns("obs_meta")} == cols
    e.dispose()


def test_normalize_rel():
    assert ud.normalize_rel("a/b/") == "a/b"
    assert ud.normalize_rel("/") == ""
    assert ud.normalize_rel("") == ""
    assert ud.normalize_rel("/a") == "a"
    assert ud.normalize_rel("é.jpg") == "é.jpg"  # NFD -> NFC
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
        "é/..",
        "a" * 4097,
    ],
)
def test_normalize_rel_rejects(bad):
    with pytest.raises(ud.InvalidRelPath):
        ud.normalize_rel(bad)
    assert issubclass(ud.InvalidRelPath, ValueError)


def test_writers_share_the_key_rule(obs_db):
    ud.set_favorite(obs_db, "é.jpg", True)
    ud.set_favorite(obs_db, "é.jpg", True)  # same key, so still one row
    ud.set_alias(obs_db, "/trips/", "T")
    ud.set_cover(obs_db, "/", "/x.jpg", None)
    assert [r.rel_path for r in ud.list_favorites(obs_db)] == ["é.jpg"]
    assert obs_db.get(ObsFolderAlias, "trips").name == "T"
    assert obs_db.get(ObsFolderCover, "").cover_rel_path == "x.jpg"


def test_foreign_keys_pragma_on(obs_db):
    assert obs_db.execute(text("PRAGMA foreign_keys")).scalar() == 1
