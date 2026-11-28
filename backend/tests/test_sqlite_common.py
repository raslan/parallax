from sqlalchemy import text

from app.services.sqlite_common import make_sqlite_engine


def test_engine_applies_pragmas(tmp_path):
    engine = make_sqlite_engine(str(tmp_path / "x.db"))
    with engine.connect() as conn:
        assert conn.execute(text("PRAGMA foreign_keys")).scalar() == 1
        assert conn.execute(text("PRAGMA journal_mode")).scalar() == "wal"
        assert conn.execute(text("PRAGMA busy_timeout")).scalar() == 30000
    engine.dispose()


def test_two_engines_are_independent(tmp_path):
    first = make_sqlite_engine(str(tmp_path / "a.db"))
    second = make_sqlite_engine(str(tmp_path / "b.db"))
    with first.begin() as conn:
        conn.execute(text("CREATE TABLE only_in_a (id INTEGER)"))
    with second.connect() as conn:
        found = conn.execute(text("SELECT name FROM sqlite_master WHERE name='only_in_a'")).first()
    assert found is None
    first.dispose()
    second.dispose()
