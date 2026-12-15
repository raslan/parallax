import sqlite3

from sqlalchemy import create_engine

from app.database import _make_folder_ids_permanent

OLD_TABLE = """CREATE TABLE library_folders (
    id INTEGER PRIMARY KEY, name VARCHAR(255) NOT NULL, path VARCHAR(1024) NOT NULL UNIQUE,
    obs_media_start VARCHAR(1024), obs_audio_start VARCHAR(1024),
    created_at DATETIME DEFAULT (CURRENT_TIMESTAMP), removed_at DATETIME,
    removed_kinds VARCHAR(32))"""


def test_an_old_folder_table_is_rebuilt_so_ids_are_never_reused(tmp_path):
    path = tmp_path / "old.db"
    con = sqlite3.connect(path)
    con.execute(OLD_TABLE)
    con.execute(
        "INSERT INTO library_folders (id, name, path) VALUES (1, 'A', '/a'), (2, 'B', '/b')"
    )
    con.commit()
    con.close()
    raw = create_engine(f"sqlite:///{path}").raw_connection()
    try:
        _make_folder_ids_permanent(raw)
        _make_folder_ids_permanent(raw)
    finally:
        raw.close()

    con = sqlite3.connect(path)
    assert [r[0] for r in con.execute("SELECT id FROM library_folders ORDER BY id")] == [1, 2]
    con.execute("DELETE FROM library_folders WHERE id = 2")
    con.execute("INSERT INTO library_folders (name, path) VALUES ('C', '/c')")
    assert con.execute("SELECT id FROM library_folders WHERE path = '/c'").fetchone() == (3,)
    con.close()


def test_images_an_older_version_quarantined_are_dropped_on_start():
    from app.database import SessionLocal, init_db
    from app.models.image import ImageFile
    from app.models.image_library import ImageLibrary
    from app.services.common import is_ignored_dir

    init_db()
    with SessionLocal() as db:
        lib = ImageLibrary(name="q", path="/tmp/q-leftovers")
        db.add(lib)
        db.flush()
        for name, status in (("a.jpg", "quarantined"), ("b.jpg", "scanned")):
            db.add(
                ImageFile(
                    library_id=lib.id,
                    path=f"/tmp/q-leftovers/{name}",
                    filename=name,
                    extension=".jpg",
                    size=1,
                    status=status,
                )
            )
        db.commit()
    try:
        init_db()
        with SessionLocal() as db:
            left = db.query(ImageFile).filter(ImageFile.path.like("/tmp/q-leftovers/%")).all()
            assert [f.filename for f in left] == ["b.jpg"]
    finally:
        with SessionLocal() as db:
            db.query(ImageFile).filter(ImageFile.path.like("/tmp/q-leftovers/%")).delete()
            db.query(ImageLibrary).filter(ImageLibrary.path == "/tmp/q-leftovers").delete()
            db.commit()
    assert is_ignored_dir("_quarantine")
