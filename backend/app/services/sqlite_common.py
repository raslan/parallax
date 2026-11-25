"""Shared SQLite engine factory, so every database gets identical pragmas."""

from sqlalchemy import Engine, create_engine
from sqlalchemy import event as _sa_event


def make_sqlite_engine(path: str) -> Engine:
    """Engine for the SQLite file at `path`: FK enforcement, WAL and a 30 s busy timeout."""
    engine = create_engine(
        f"sqlite:///{path}",
        connect_args={"check_same_thread": False},
    )

    @_sa_event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_conn, _record):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=30000")
        cursor.close()

    return engine
