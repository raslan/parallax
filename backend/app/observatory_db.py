"""Observatory's own SQLite file (`DATA_DIR/observatory.db`), apart from the main database.

It holds the user's data (favorites, folder names and covers) and a rebuildable index of the
files under each Observatory root, so wiping the index never touches what the user chose.
"""

import logging
import os
import sqlite3
import time

from sqlalchemy import inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.database import DATA_DIR
from app.services.sqlite_common import make_sqlite_engine

logger = logging.getLogger(__name__)

obs_engine = make_sqlite_engine(f"{DATA_DIR}/observatory.db")

ObsSession = sessionmaker(autocommit=False, autoflush=False, bind=obs_engine)

# The layout version stamped in `PRAGMA user_version`. Version 1 is the first multi-root layout;
# the unreleased single-root files are version 0 (see `init_observatory_db`).
SCHEMA_VERSION = 1


class ObsBase(DeclarativeBase):
    pass


class ObservatoryUnavailable(Exception):
    """The database was made by a newer build; the routes answer 503 and the file is untouched."""

    def __init__(self) -> None:
        super().__init__("Observatory data was made by a newer version")


# Set by `init_observatory_db()` on the default engine when the file's schema is newer than this
# build's; `get_obs_db` then refuses every request.
newer_schema = False


def get_obs_db():
    if newer_schema:
        raise ObservatoryUnavailable()
    db = ObsSession()
    try:
        yield db
    finally:
        db.close()


# (table, column, DDL) added after a table first shipped; no migration tool.
_COLUMN_GUARDS: list[tuple[str, str, str]] = [
    ("obs_peaks", "src_size", "BIGINT"),
    ("obs_peaks", "src_mtime_ns", "BIGINT"),
    ("obs_entry", "live_clip", "TEXT"),
    ("obs_entry", "live_of", "TEXT"),
    ("obs_entry", "live_sig", "TEXT"),
    ("obs_entry", "added_at", "REAL"),
    ("obs_root", "removed_at", "VARCHAR(32)"),
    ("obs_root", "audio_start", "TEXT"),
    ("obs_entry", "length_checked", "BOOLEAN"),
]


_ROOT_COLUMNS = "id, path, name, position, last_scan_at, last_scan_status, removed_at, audio_start"


def _make_root_ids_permanent(engine) -> None:
    """Rebuild `obs_root` with AUTOINCREMENT when an older file made it without, so a removed
    library's id is never given to a new one. Every row keeps its id, and foreign keys are off for
    the swap, since dropping the old table would otherwise cascade-delete every library's index.
    Runs on its own connection (a pragma cannot change inside a transaction) and all or nothing."""
    path = engine.url.database
    if not path:
        return
    con = sqlite3.connect(path, isolation_level=None, timeout=30)
    try:
        sql = con.execute("SELECT sql FROM sqlite_master WHERE name = 'obs_root'").fetchone()
        if sql is None or "AUTOINCREMENT" in (sql[0] or "").upper():
            return
        con.execute("PRAGMA foreign_keys = OFF")
        con.execute("BEGIN IMMEDIATE")
        try:
            con.execute(
                "CREATE TABLE obs_root_new (id INTEGER PRIMARY KEY AUTOINCREMENT, "
                "path TEXT NOT NULL UNIQUE, name TEXT NOT NULL, position INTEGER NOT NULL, "
                "last_scan_at VARCHAR(32), last_scan_status VARCHAR(16), "
                "removed_at VARCHAR(32), audio_start TEXT)"
            )
            # _ROOT_COLUMNS is a constant, so nothing user-supplied is interpolated.
            con.execute(
                f"INSERT INTO obs_root_new ({_ROOT_COLUMNS}) "  # noqa: S608
                f"SELECT {_ROOT_COLUMNS} FROM obs_root"
            )
            con.execute("DROP TABLE obs_root")
            con.execute("ALTER TABLE obs_root_new RENAME TO obs_root")
            con.execute("COMMIT")
        except Exception:
            con.execute("ROLLBACK")
            raise
    finally:
        con.close()


def _move_aside(engine) -> str | None:
    """Rename the database file (and its -wal/-shm) to `<file>.old-<unix time>`, never onto an
    existing file. Returns the new path, or None when there is no file to move."""
    path = engine.url.database
    if not path or not os.path.exists(path):
        return None
    with engine.connect() as conn:  # fold the WAL into the main file before renaming
        conn.exec_driver_sql("PRAGMA wal_checkpoint(TRUNCATE)")
    engine.dispose()
    stamp = int(time.time())
    while any(os.path.exists(f"{path}.old-{stamp}{s}") for s in ("", "-wal", "-shm")):
        stamp += 1
    for suffix in ("", "-wal", "-shm"):
        if os.path.exists(path + suffix):
            os.rename(path + suffix, f"{path}.old-{stamp}{suffix}")
    return f"{path}.old-{stamp}"


def init_observatory_db(engine=None, guards=None) -> bool:
    """Create the tables and add any missing columns. Safe to run on every start.

    False (nothing touched) when the file's `PRAGMA user_version` is newer than this build's
    `SCHEMA_VERSION`; on the default engine that also makes `get_obs_db` answer 503.

    A file with observatory tables and a lower version is the pre-multi-root development shape:
    it is MOVED ASIDE to `<file>.old-<time>` (user data intact in it) and a fresh schema is
    created. That exists only for the one pre-release bump to version 1; every later
    `SCHEMA_VERSION` bump must migrate in place (ALTER guards) and never move or drop user data.
    `guards` defaults to the module list; tests pass their own.
    """
    global newer_schema
    from app.models import observatory  # noqa: F401

    engine = engine or obs_engine
    guards = _COLUMN_GUARDS if guards is None else guards
    with engine.connect() as conn:
        version = conn.exec_driver_sql("PRAGMA user_version").scalar()
        has_tables = any(n.startswith("obs_") for n in inspect(conn).get_table_names())
    if version > SCHEMA_VERSION:
        logger.error("observatory.db was made by a newer version; leaving it untouched")
        if engine is obs_engine:
            newer_schema = True
        return False
    if engine is obs_engine:
        newer_schema = False
    if version < SCHEMA_VERSION and has_tables:
        moved = _move_aside(engine)
        logger.warning("observatory.db has an older layout; moved it to %s", moved)
    ObsBase.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        conn.exec_driver_sql(f"PRAGMA user_version = {SCHEMA_VERSION}")
    with engine.begin() as conn:
        for table, column, ddl in guards:
            # Re-inspect on this connection each time so an earlier ALTER is seen.
            have = {c["name"] for c in inspect(conn).get_columns(table)}
            if column not in have:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))
    _make_root_ids_permanent(engine)
    return True
