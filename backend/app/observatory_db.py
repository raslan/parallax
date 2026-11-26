"""Observatory's own SQLite file (`DATA_DIR/observatory.db`), apart from the main database.

It holds the user's data (favorites, folder names and covers) and a rebuildable index of the
files under each Observatory root, so wiping the index never touches what the user chose.
"""

from sqlalchemy import inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.database import DATA_DIR
from app.services.sqlite_common import make_sqlite_engine

obs_engine = make_sqlite_engine(f"{DATA_DIR}/observatory.db")

ObsSession = sessionmaker(autocommit=False, autoflush=False, bind=obs_engine)

# Bumped when a table is redefined in a way an ALTER cannot express. A file below it (the
# unreleased single-root schema is version 0) has its tables dropped and recreated at start.
SCHEMA_VERSION = 1


class ObsBase(DeclarativeBase):
    pass


def get_obs_db():
    db = ObsSession()
    try:
        yield db
    finally:
        db.close()


# (table, column, DDL) added after a table first shipped; no migration tool.
_COLUMN_GUARDS: list[tuple[str, str, str]] = []


def init_observatory_db(engine=None, guards=None) -> None:
    """Create the tables and add any missing columns. Safe to run on every start.

    A file whose `PRAGMA user_version` is below `SCHEMA_VERSION` is a development database from
    before the multi-root schema (nothing shipped on it): its tables are dropped and recreated,
    user data included. `guards` defaults to the module list; tests pass their own.
    """
    from app.models import observatory  # noqa: F401

    engine = engine or obs_engine
    guards = _COLUMN_GUARDS if guards is None else guards
    with engine.begin() as conn:
        if conn.exec_driver_sql("PRAGMA user_version").scalar() < SCHEMA_VERSION:
            ObsBase.metadata.drop_all(bind=conn)
            conn.exec_driver_sql(f"PRAGMA user_version = {SCHEMA_VERSION}")
    ObsBase.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        for table, column, ddl in guards:
            # Re-inspect on this connection each time so an earlier ALTER is seen.
            have = {c["name"] for c in inspect(conn).get_columns(table)}
            if column not in have:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))
