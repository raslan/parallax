import sqlalchemy as sa

from app import main


def test_dead_columns_are_dropped_once_and_the_rest_is_kept(tmp_path, monkeypatch):
    engine = sa.create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with engine.begin() as conn:
        conn.execute(sa.text("CREATE TABLE files (id INTEGER PRIMARY KEY, clip_embedding TEXT)"))
        conn.execute(
            sa.text(
                "CREATE TABLE images (id INTEGER PRIMARY KEY, siglip_embedding TEXT, phash INT)"
            )
        )
        conn.execute(
            sa.text(
                "CREATE TABLE libraries (id INTEGER PRIMARY KEY, name TEXT,"
                " scan_automatically BOOL, auto_transcode_corrupt BOOL)"
            )
        )
        conn.execute(
            sa.text(
                "CREATE TABLE audio_libraries (id INTEGER PRIMARY KEY, scan_automatically BOOL)"
            )
        )
        conn.execute(sa.text("INSERT INTO libraries (name, scan_automatically) VALUES ('L', 1)"))
    monkeypatch.setattr("app.database.engine", engine)

    main._drop_dead_columns()
    main._drop_dead_columns()

    with engine.connect() as conn:
        cols = {
            table: [r[1] for r in conn.execute(sa.text(f"PRAGMA table_info({table})"))]
            for table in ("files", "images", "libraries", "audio_libraries")
        }
        assert cols == {
            "files": ["id"],
            "images": ["id", "phash"],
            "libraries": ["id", "name"],
            "audio_libraries": ["id"],
        }
        assert conn.execute(sa.text("SELECT name FROM libraries")).scalar() == "L"
