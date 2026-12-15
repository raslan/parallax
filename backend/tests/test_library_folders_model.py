import pytest

from app.database import SessionLocal, init_db
from app.models.audio_library import AudioLibrary
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.models.library_folder import LibraryFolder


@pytest.fixture
def db():
    init_db()
    with SessionLocal() as session:
        _wipe(session)
        yield session
        _wipe(session)


def _wipe(session):
    for model in (Library, ImageLibrary, AudioLibrary, LibraryFolder):
        session.query(model).delete()
    session.commit()


def test_libraries_sharing_a_path_get_one_folder(db, tmp_path):
    shared = tmp_path / "mixed"
    lone = tmp_path / "songs"
    shared.mkdir()
    lone.mkdir()
    db.add_all(
        [
            Library(name="Mixed", path=str(shared)),
            ImageLibrary(name="Mixed pics", path=str(shared) + "/"),
            AudioLibrary(name="Songs", path=str(lone)),
        ]
    )
    db.commit()

    init_db()

    db.expire_all()
    video = db.query(Library).one()
    image = db.query(ImageLibrary).one()
    audio = db.query(AudioLibrary).one()
    assert video.folder_id == image.folder_id
    assert audio.folder_id != video.folder_id
    folders = {f.id: f for f in db.query(LibraryFolder).all()}
    assert len(folders) == 2
    assert folders[video.folder_id].name == "Mixed"
    assert folders[audio.folder_id].path == str(lone)


def test_a_retargeted_link_reuses_its_folder_row_instead_of_colliding(db, tmp_path):
    from app.services.library_folders import _find_or_create

    first = tmp_path / "first"
    second = tmp_path / "second"
    first.mkdir()
    second.mkdir()
    link = tmp_path / "link"
    link.symlink_to(first)
    row = _find_or_create(db, str(link), "Link")
    db.commit()

    link.unlink()
    link.symlink_to(second)

    assert _find_or_create(db, str(link), "Link").id == row.id
    assert db.query(LibraryFolder).count() == 1


def test_backfill_is_idempotent_and_joins_new_libraries(db, tmp_path):
    folder = tmp_path / "media"
    folder.mkdir()
    db.add(Library(name="Media", path=str(folder)))
    db.commit()
    init_db()
    init_db()
    assert db.query(LibraryFolder).count() == 1

    db.add(AudioLibrary(name="Media audio", path=str(folder)))
    db.commit()
    init_db()

    db.expire_all()
    assert db.query(LibraryFolder).count() == 1
    assert db.query(AudioLibrary).one().folder_id == db.query(Library).one().folder_id


def test_a_folder_left_with_no_library_is_listed_as_removed_and_restores_what_it_holds(
    lib_env, tmp_path
):
    from app.models.library_folder import LibraryFolder
    from app.services.library_folders import backfill_library_folders

    media = tmp_path / "media"
    media.mkdir()
    (media / "a.mp3").write_bytes(b"x")
    with lib_env.Session() as s:
        s.add(LibraryFolder(name="Old", path=str(media)))
        s.commit()
        backfill_library_folders(s)

    assert lib_env.client.get("/api/library-folders").json() == []
    (old,) = lib_env.client.get("/api/library-folders", params={"removed": True}).json()

    back = lib_env.client.post(f"/api/library-folders/{old['id']}/restore")

    assert [lib["kind"] for lib in back.json()["libraries"]] == ["audio"]
