from app.database import engine, init_db


def _audio_file_cols(conn):
    import sqlalchemy as sa

    return [r[1] for r in conn.execute(sa.text("PRAGMA table_info(audio_files)"))]


def test_init_db_alter_guard_adds_and_is_idempotent():
    import sqlalchemy as sa

    with engine.begin() as conn:
        if "shared_audio" in _audio_file_cols(conn):
            conn.execute(sa.text("ALTER TABLE audio_files DROP COLUMN shared_audio"))
        assert "shared_audio" not in _audio_file_cols(conn)

    init_db()
    with engine.connect() as conn:
        assert "shared_audio" in _audio_file_cols(conn)

    init_db()
    with engine.connect() as conn:
        assert "shared_audio" in _audio_file_cols(conn)
