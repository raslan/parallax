"""Observatory's own SQLite file (`DATA_DIR/observatory.db`), apart from the main database.

It holds the user's data (favorites, folder names and covers) and a rebuildable index of the
files under each Observatory root, so wiping the index never touches what the user chose.
"""

import logging
import os
import time

from sqlalchemy import inspect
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


def init_observatory_db(engine=None) -> bool:
    """Create the tables. Safe to run on every start.

    False (nothing touched) when the file's `PRAGMA user_version` is newer than this build's
    `SCHEMA_VERSION`; on the default engine that also makes `get_obs_db` answer 503.

    A file with observatory tables and a lower version is the pre-multi-root development shape:
    it is MOVED ASIDE to `<file>.old-<time>` (user data intact in it) and a fresh schema is
    created. That exists only for the one pre-release bump to version 1; every later
    `SCHEMA_VERSION` bump must migrate in place (ALTER guards) and never move or drop user data.
    """
    global newer_schema
    from app.models import observatory  # noqa: F401

    engine = engine or obs_engine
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
        have = {c["name"] for c in inspect(conn).get_columns("obs_lib_favorite")}
        for name, kind in (("size", "BIGINT"), ("byte_hash", "VARCHAR(32)")):
            if name not in have:
                conn.exec_driver_sql(f"ALTER TABLE obs_lib_favorite ADD COLUMN {name} {kind}")
        conn.exec_driver_sql(f"PRAGMA user_version = {SCHEMA_VERSION}")
    return True
