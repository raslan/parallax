"""Observatory's own SQLite file (`DATA_DIR/observatory.db`), apart from the main database.

It holds the user's data (favorites, folder names and covers) and a rebuildable index of the
files under the Observatory root, so wiping the index never touches what the user chose.
"""

from sqlalchemy import inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.database import DATA_DIR
from app.services.sqlite_common import make_sqlite_engine

obs_engine = make_sqlite_engine(f"{DATA_DIR}/observatory.db")

ObsSession = sessionmaker(autocommit=False, autoflush=False, bind=obs_engine)


class ObsBase(DeclarativeBase):
    pass


def get_obs_db():
    db = ObsSession()
    try:
        yield db
    finally:
        db.close()


# (table, column, DDL) added after a table first shipped; no migration tool.
_COLUMN_GUARDS: list[tuple[str, str, str]] = [
    ("obs_entry", "disk_rel", "TEXT"),
    ("obs_entry", "name_key", "TEXT"),
]


def backfill_name_keys(engine) -> int:
    """Fill `name_key` on rows that predate it. Idempotent; returns the rows filled."""
    from app.services.observatory_keys import name_key

    done = 0
    with engine.begin() as conn:
        while True:
            rows = conn.execute(
                text("SELECT rel_path, name FROM obs_entry WHERE name_key IS NULL LIMIT 2000")
            ).all()
            if not rows:
                return done
            conn.execute(
                text("UPDATE obs_entry SET name_key = :k WHERE rel_path = :p"),
                [{"k": name_key(name), "p": path} for path, name in rows],
            )
            done += len(rows)


def init_observatory_db(engine=None, guards=None) -> None:
    """Create the tables and add any missing columns. Safe to run on every start.

    `guards` defaults to the module list; tests pass their own.
    """
    from app.models import observatory  # noqa: F401

    engine = engine or obs_engine
    guards = _COLUMN_GUARDS if guards is None else guards
    ObsBase.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        for table, column, ddl in guards:
            # Re-inspect on this connection each time so an earlier ALTER is seen.
            have = {c["name"] for c in inspect(conn).get_columns(table)}
            if column not in have:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))
    backfill_name_keys(engine)
