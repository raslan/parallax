import os

from sqlalchemy import text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.services.sqlite_common import make_sqlite_engine

DATA_DIR = os.environ.get("DATA_DIR", "/app/data")
os.makedirs(DATA_DIR, exist_ok=True)

engine = make_sqlite_engine(f"{DATA_DIR}/transcoder.db")


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _make_folder_ids_permanent(raw) -> None:
    """Rebuild `library_folders` with AUTOINCREMENT when an older file made it without, so a
    forgotten folder's id is never reused. Rows keep their ids; foreign keys are off for the swap.
    """
    from typing import cast

    from sqlalchemy import MetaData, Table, insert, select
    from sqlalchemy.dialects import sqlite
    from sqlalchemy.schema import CreateTable

    from app.models.library_folder import LibraryFolder

    table = cast(Table, LibraryFolder.__table__)
    cur = raw.cursor()
    cur.execute("SELECT sql FROM sqlite_master WHERE name='library_folders'")
    current = (cur.fetchone() or ("",))[0] or ""
    if current and "AUTOINCREMENT" not in current.upper():
        dialect = sqlite.dialect()
        old = table.to_metadata(MetaData())
        new = table.to_metadata(MetaData(), name="library_folders_new")
        copy = insert(new).from_select([c.name for c in new.columns], select(old))
        cur.execute("PRAGMA foreign_keys=OFF")
        cur.execute(str(CreateTable(new).compile(dialect=dialect)))
        cur.execute(str(copy.compile(dialect=dialect)))
        cur.execute("DROP TABLE library_folders")
        cur.execute("ALTER TABLE library_folders_new RENAME TO library_folders")
        raw.commit()
        cur.execute("PRAGMA foreign_keys=ON")
    cur.close()


def init_db():
    from app.models import (  # noqa: F401  # noqa: F401
        audio_file,
        audio_library,
        auth,
        download,
        file,
        gallery_download,
        image,
        image_library,
        job,
        library,
        library_folder,
        original,
        schedule,
        settings,
        stats,
    )

    Base.metadata.create_all(bind=engine)

    # Drop stale FK on jobs.library_id — it referenced only `libraries` (video),
    # breaking image library scan jobs. Recreate table without the constraint.
    raw = engine.raw_connection()
    try:
        cur = raw.cursor()
        cur.execute("SELECT sql FROM sqlite_master WHERE name='jobs'")
        jobs_sql = (cur.fetchone() or ("",))[0]
        if "REFERENCES libraries" in jobs_sql:
            cur.execute("PRAGMA foreign_keys=OFF")
            cur.execute("""
                CREATE TABLE jobs_new (
                    id INTEGER NOT NULL,
                    type VARCHAR(32) NOT NULL,
                    status VARCHAR(32) NOT NULL,
                    library_id INTEGER,
                    progress FLOAT NOT NULL,
                    total_files INTEGER NOT NULL,
                    processed_files INTEGER NOT NULL,
                    settings TEXT,
                    error TEXT,
                    created_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
                    started_at DATETIME,
                    finished_at DATETIME,
                    current_file TEXT,
                    PRIMARY KEY (id)
                )
            """)
            cur.execute("""
                INSERT INTO jobs_new
                SELECT id, type, status, library_id, progress, total_files,
                       processed_files, settings, error, created_at,
                       started_at, finished_at, current_file
                FROM jobs
            """)
            cur.execute("DROP TABLE jobs")
            cur.execute("ALTER TABLE jobs_new RENAME TO jobs")
            raw.commit()
            cur.execute("PRAGMA foreign_keys=ON")
        cur.close()
    finally:
        raw.close()

    # Prune was renamed Organize: carry the saved root over to its new settings key.
    with engine.begin() as conn:
        conn.execute(
            text(
                "UPDATE settings SET key='organize_root' WHERE key='prune_root' "
                "AND NOT EXISTS (SELECT 1 FROM settings WHERE key='organize_root')"
            )
        )

    # Themes were renamed: the old "parallax" (Ayu, gold) is now "elegance" and the old
    # "nightfall" is now "parallax" (the new default). Swap the saved id exactly once. The marker
    # row is what makes this safe to run on every start: a second swap would turn the *new*
    # "parallax" into "elegance". A fresh install has no `theme` row, so only the marker is written.
    with engine.begin() as conn:
        if conn.execute(text("SELECT 1 FROM settings WHERE key='theme_ids_v2'")).first() is None:
            conn.execute(
                text(
                    "UPDATE settings SET value = CASE value "
                    "WHEN 'parallax' THEN 'elegance' WHEN 'nightfall' THEN 'parallax' END "
                    "WHERE key='theme' AND value IN ('parallax', 'nightfall')"
                )
            )
            conn.execute(text("INSERT INTO settings (key, value) VALUES ('theme_ids_v2', '1')"))

    # Lightweight migrations for columns added after initial creation
    with engine.begin() as conn:
        for sql in [
            "ALTER TABLE libraries ADD COLUMN last_scanned_at DATETIME",
            "ALTER TABLE jobs ADD COLUMN current_file TEXT",
            "ALTER TABLE files ADD COLUMN codec_name TEXT",
            "ALTER TABLE files ADD COLUMN video_bitrate INTEGER",
            "ALTER TABLE files ADD COLUMN file_width INTEGER",
            "ALTER TABLE files ADD COLUMN file_height INTEGER",
            "ALTER TABLE files ADD COLUMN file_fps REAL",
            "ALTER TABLE files ADD COLUMN file_date REAL",
            "ALTER TABLE files ADD COLUMN extension TEXT",
            "ALTER TABLE files ADD COLUMN phash INTEGER",
            "ALTER TABLE files ADD COLUMN phash_frames TEXT",
            "ALTER TABLE files ADD COLUMN phash_scanned_at DATETIME",
            "ALTER TABLE files ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP",
            "ALTER TABLE images ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP",
            "ALTER TABLE downloads ADD COLUMN playlist_id TEXT",
            "ALTER TABLE downloads ADD COLUMN playlist_title TEXT",
            "ALTER TABLE downloads ADD COLUMN source_url TEXT",
            "ALTER TABLE files ADD COLUMN file_mtime REAL",
            "ALTER TABLE images ADD COLUMN file_mtime REAL",
            "ALTER TABLE files ADD COLUMN byte_hash TEXT",
            "ALTER TABLE files ADD COLUMN shared_audio TEXT",
            "ALTER TABLE files ADD COLUMN container TEXT",
            "ALTER TABLE files ADD COLUMN audio_tracks TEXT",
            "ALTER TABLE files ADD COLUMN subtitle_tracks TEXT",
            "ALTER TABLE files ADD COLUMN attachment_count INTEGER",
            "ALTER TABLE audio_files ADD COLUMN shared_audio TEXT",
            "ALTER TABLE audio_files ADD COLUMN length_checked BOOLEAN",
            "ALTER TABLE gallery_downloads ADD COLUMN log_tail TEXT",
            "ALTER TABLE images ADD COLUMN content_scanned_at DATETIME",
            "ALTER TABLE images ADD COLUMN orientation INTEGER",
            "ALTER TABLE images ADD COLUMN live_clip TEXT",
            "ALTER TABLE library_folders ADD COLUMN removed_at DATETIME",
            "ALTER TABLE library_folders ADD COLUMN removed_kinds VARCHAR(32)",
            *(
                f"ALTER TABLE {table} ADD COLUMN folder_id INTEGER REFERENCES library_folders(id)"
                for table in ("libraries", "audio_libraries", "image_libraries")
            ),
        ]:
            try:
                conn.execute(text(sql))
            except Exception:
                pass  # column already exists

        # Backfill updated_at for rows that predate the column — safe to run
        # every startup, only touches rows still NULL.
        conn.execute(
            text(
                "UPDATE files SET updated_at = COALESCE(scanned_at, created_at, CURRENT_TIMESTAMP) "
                "WHERE updated_at IS NULL"
            )
        )
        conn.execute(
            text(
                "UPDATE images "
                "SET updated_at = COALESCE(scanned_at, created_at, CURRENT_TIMESTAMP) "
                "WHERE updated_at IS NULL"
            )
        )
        # Belt-and-braces orphan sweep: any gallery download still marked running
        # at DB-init time was killed by a container restart. The primary sweep is
        # main._reap_orphaned_galleries(); both are idempotent.
        conn.execute(
            text(
                "UPDATE gallery_downloads "
                "SET status='failed', error='Interrupted by container restart' "
                "WHERE status='running'"
            )
        )

        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS idx_files_library_updated "
                "ON files(library_id, updated_at)"
            )
        )
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS idx_images_library_updated "
                "ON images(library_id, updated_at)"
            )
        )

        # Remove orphaned records left by prior race conditions. Delete children
        # before parents so FK enforcement (now ON) doesn't reject the deletes.
        # video_detections is dead schema (video AI scan removed) — only cleaned up
        # on installs where the table still exists from before the removal.
        try:
            conn.execute(
                text("""
                DELETE FROM video_detections
                WHERE file_id IN (
                    SELECT id FROM files
                    WHERE library_id NOT IN (SELECT id FROM libraries)
                )
            """)
            )
        except Exception:
            pass  # table doesn't exist on fresh installs
        conn.execute(text("DELETE FROM files WHERE library_id NOT IN (SELECT id FROM libraries)"))
        conn.execute(
            text("""
            DELETE FROM image_detections
            WHERE image_id IN (
                SELECT id FROM images
                WHERE library_id NOT IN (SELECT id FROM image_libraries)
            )
        """)
        )
        conn.execute(
            text("DELETE FROM images WHERE library_id NOT IN (SELECT id FROM image_libraries)")
        )
        # Images an older version quarantined have no place in the library any more.
        conn.execute(
            text(
                "DELETE FROM image_detections WHERE image_id IN "
                "(SELECT id FROM images WHERE status = 'quarantined')"
            )
        )
        conn.execute(text("DELETE FROM images WHERE status = 'quarantined'"))
        conn.execute(
            text(
                "DELETE FROM audio_files "
                "WHERE library_id NOT IN (SELECT id FROM audio_libraries)"
            )
        )

    raw = engine.raw_connection()
    try:
        _make_folder_ids_permanent(raw)
    finally:
        raw.close()

    from app.services.library_folders import backfill_library_folders

    with SessionLocal() as db:
        backfill_library_folders(db)
