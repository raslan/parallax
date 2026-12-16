import os

import pytest
from sqlalchemy import create_engine, text

from app import compat
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.library_folder import LibraryFolder
from app.models.original import Backup
from app.services import originals


@pytest.fixture
def db(fs_db):
    with fs_db() as session:
        yield session


def _file(path, data=b"x"):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return str(path)


def test_old_flat_backups_get_a_record_and_move_into_their_kind_folder(db, tmp_path):
    _file(tmp_path / "shows" / "_originals" / "a.mkv")
    _file(tmp_path / "shows" / "_originals" / "b.mp3")
    _file(tmp_path / "shows" / "_originals" / "notes.txt")

    assert compat.adopt_flat_originals(db, str(tmp_path)) == 2

    backups = tmp_path / "shows" / "_originals"
    assert (backups / "video" / "a.mkv").is_file()
    assert (backups / "audio" / "b.mp3").is_file()
    assert (backups / "notes.txt").is_file()
    records = {r.kind: r for r in db.query(Backup)}
    assert records["video"].original_path == str(tmp_path / "shows" / "a.mkv")
    assert records["audio"].state == "done"
    assert compat.adopt_flat_originals(db, str(tmp_path)) == 0


def test_an_adopted_backup_restores_beside_its_folder(db, tmp_path):
    _file(tmp_path / "_originals" / "movie.avi", b"old")
    compat.adopt_flat_originals(db, str(tmp_path))
    record = db.query(Backup).one()

    done = originals.restore(db, record)

    assert done.path == str(tmp_path / "movie.avi")
    assert (tmp_path / "movie.avi").read_bytes() == b"old"


def test_old_quarantined_images_become_backups_with_their_clip(db, tmp_path):
    library = ImageLibrary(name="pics", path=str(tmp_path))
    db.add(library)
    db.flush()
    photo = _file(tmp_path / "trip" / "_quarantine" / "p_7.jpg")
    _file(tmp_path / "trip" / "_quarantine" / "p_7.MOV")
    kept = _file(tmp_path / "trip" / "keep.jpg")
    for path, name, status in ((photo, "p.jpg", "quarantined"), (kept, "keep.jpg", "scanned")):
        db.add(
            ImageFile(
                library_id=library.id,
                path=path,
                filename=name,
                extension=".jpg",
                size=1,
                status=status,
            )
        )
    db.commit()

    assert compat.adopt_quarantined_images(db) == 1

    record = db.query(Backup).one()
    assert record.kind == "image"
    assert record.original_path == str(tmp_path / "trip" / "p.jpg")
    assert record.clip_backup_path and os.path.isfile(record.clip_backup_path)
    assert [f.filename for f in db.query(ImageFile)] == ["keep.jpg"]
    assert not (tmp_path / "trip" / "_quarantine").exists()


def _old_observatory(tmp_path, root_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'obs.db'}")
    with engine.begin() as conn:
        for sql in (
            "CREATE TABLE obs_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
            "CREATE TABLE obs_root (id INTEGER PRIMARY KEY, path TEXT, audio_start TEXT)",
            "CREATE TABLE obs_favorite (root_id INT, rel_path TEXT, created_at TEXT)",
            "CREATE TABLE obs_folder_alias (root_id INT, folder TEXT, name TEXT)",
            "CREATE TABLE obs_folder_cover "
            "(root_id INT, folder TEXT, cover_rel_path TEXT, color TEXT)",
            "CREATE TABLE obs_lib_favorite (folder_id INT, rel_path TEXT, created_at TEXT, "
            "PRIMARY KEY (folder_id, rel_path))",
            "CREATE TABLE obs_lib_alias (folder_id INT, folder TEXT, name TEXT, "
            "PRIMARY KEY (folder_id, folder))",
            "CREATE TABLE obs_lib_cover (folder_id INT, folder TEXT, cover_rel_path TEXT, "
            "color TEXT, PRIMARY KEY (folder_id, folder))",
        ):
            conn.execute(text(sql))
        conn.execute(text("INSERT INTO obs_root (id, path) VALUES (1, :p)"), {"p": root_path})
        conn.execute(
            text(
                "INSERT INTO obs_favorite VALUES (1, 'Travel/a.jpg', '2026-01-01 00:00:00'), "
                "(1, 'Other/b.jpg', '2026-01-02 00:00:00')"
            )
        )
        conn.execute(text("INSERT INTO obs_folder_alias VALUES (1, 'Travel', 'Trips')"))
        conn.execute(
            text("INSERT INTO obs_folder_cover VALUES (1, 'Travel', 'Travel/a.jpg', '#112233')")
        )
    return engine


def _choices(engine, folder_id):
    with engine.connect() as conn:
        args = {"f": folder_id}
        return (
            sorted(
                r[0]
                for r in conn.execute(
                    text("SELECT rel_path FROM obs_lib_favorite WHERE folder_id = :f"), args
                )
            ),
            conn.execute(
                text("SELECT folder, name FROM obs_lib_alias WHERE folder_id = :f"), args
            ).all(),
            conn.execute(
                text(
                    "SELECT folder, cover_rel_path, color FROM obs_lib_cover WHERE folder_id = :f"
                ),
                args,
            ).all(),
        )


def test_old_observatory_choices_follow_the_folder_at_the_same_path(db, tmp_path):
    engine = _old_observatory(tmp_path, str(tmp_path / "media"))
    folder = LibraryFolder(name="media", path=str(tmp_path / "media"))
    db.add(folder)
    db.commit()

    assert compat.import_observatory_choices(db, engine) == 4

    assert _choices(engine, folder.id) == (
        ["Other/b.jpg", "Travel/a.jpg"],
        [("Travel", "Trips")],
        [("Travel", "Travel/a.jpg", "#112233")],
    )
    assert compat.import_observatory_choices(db, engine) == 0


def test_a_removed_choice_is_not_brought_back(db, tmp_path):
    engine = _old_observatory(tmp_path, str(tmp_path / "media"))
    folder = LibraryFolder(name="media", path=str(tmp_path / "media"))
    db.add(folder)
    db.commit()
    compat.import_observatory_choices(db, engine)
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM obs_lib_favorite"))

    compat.import_observatory_choices(db, engine)

    assert _choices(engine, folder.id)[0] == []


def test_choices_are_shifted_when_the_new_folder_is_larger_or_smaller(db, tmp_path):
    engine = _old_observatory(tmp_path, str(tmp_path / "media" / "pics"))
    bigger = LibraryFolder(name="media", path=str(tmp_path / "media"))
    smaller = LibraryFolder(name="travel", path=str(tmp_path / "media" / "pics" / "Travel"))
    db.add_all([bigger, smaller])
    db.commit()

    compat.import_observatory_choices(db, engine)

    assert _choices(engine, bigger.id)[0] == ["pics/Other/b.jpg", "pics/Travel/a.jpg"]
    assert _choices(engine, bigger.id)[1] == [("pics/Travel", "Trips")]
    assert _choices(engine, smaller.id) == (
        ["a.jpg"],
        [("", "Trips")],
        [("", "a.jpg", "#112233")],
    )


def test_nothing_happens_without_the_old_tables(db, tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'empty.db'}")
    db.add(LibraryFolder(name="media", path=str(tmp_path)))
    db.commit()

    assert compat.import_observatory_choices(db, engine) == 0


def test_the_old_thumbnail_caches_are_deleted_and_nothing_else(tmp_path, monkeypatch):
    monkeypatch.setattr("app.config.DATA_DIR", str(tmp_path))
    for name in ("thumbnails", "image-thumbnails", "observatory-thumbnails"):
        _file(tmp_path / name / "lib1" / "a.webp")
    keep = _file(tmp_path / "thumbs" / "video" / "1.480.webp")
    organize = _file(tmp_path / "organize-thumbnails" / "x.jpg")

    assert compat.drop_old_thumbnail_caches() == 3

    assert not (tmp_path / "thumbnails").exists()
    assert not (tmp_path / "image-thumbnails").exists()
    assert not (tmp_path / "observatory-thumbnails").exists()
    assert os.path.exists(keep) and os.path.exists(organize)
    assert compat.drop_old_thumbnail_caches() == 0
