import pytest
from sqlalchemy.orm import sessionmaker

from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibAlias, ObsLibCover, ObsLibFavorite
from app.services import observatory_data as data
from app.services import observatory_repath


@pytest.fixture
def obs_session(obs_db, monkeypatch):
    """The module's own sessions point at the test database."""
    monkeypatch.setattr(data, "ObsSession", sessionmaker(bind=obs_db.get_bind()))
    return obs_db


def test_favorite_is_per_folder_and_idempotent(obs_db):
    data.set_favorite(obs_db, 1, "a/x.jpg", True)
    data.set_favorite(obs_db, 1, "a/x.jpg", True)
    data.set_favorite(obs_db, 2, "a/x.jpg", True)
    assert [p for p, _ in data.favorites(obs_db, 1)] == ["a/x.jpg"]
    data.set_favorite(obs_db, 1, "a/x.jpg", False)
    data.set_favorite(obs_db, 1, "a/x.jpg", False)
    assert data.favorites(obs_db, 1) == []
    assert len(data.favorites(obs_db, 2)) == 1


def test_keys_are_normalised(obs_db):
    data.set_favorite(obs_db, 1, "/a/x.jpg/", True)
    assert [p for p, _ in data.favorites(obs_db, 1)] == ["a/x.jpg"]


def test_alias_set_change_and_clear(obs_db):
    data.set_alias(obs_db, 1, "a", "Alpha")
    data.set_alias(obs_db, 1, "a", "Beta")
    assert data.aliases(obs_db, 1) == {"a": "Beta"}
    data.set_alias(obs_db, 1, "a", "  ")
    assert data.aliases(obs_db, 1) == {}


def test_cover_set_and_remove(obs_db):
    data.set_cover(obs_db, 1, "a", "a/x.jpg", "#112233")
    assert data.covers(obs_db, 1) == {"a": ("a/x.jpg", "#112233")}
    data.set_cover(obs_db, 1, "a", None, None)
    assert data.covers(obs_db, 1) == {}


def test_kept_counts_per_folder(obs_db):
    data.set_favorite(obs_db, 1, "a.jpg", True)
    data.set_favorite(obs_db, 1, "b.jpg", True)
    data.set_alias(obs_db, 2, "x", "X")
    assert data.kept_counts(obs_db) == {1: (2, 0), 2: (0, 1)}


def test_forget_deletes_one_folders_data_only(obs_session):
    for folder_id in (1, 2):
        data.set_favorite(obs_session, folder_id, "a.jpg", True)
        data.set_alias(obs_session, folder_id, "a", "A")
        data.set_cover(obs_session, folder_id, "a", "a.jpg", None)
    data.forget(1)
    obs_session.expire_all()
    for table in (ObsLibFavorite, ObsLibAlias, ObsLibCover):
        assert [r.folder_id for r in obs_session.query(table)] == [2]


def test_a_favorite_follows_a_rename_inside_its_folder(obs_session, fs_db, monkeypatch, tmp_path):
    root = tmp_path / "lib"
    root.mkdir()
    with fs_db() as main:
        main.add(LibraryFolder(id=7, name="lib", path=str(root)))
        main.commit()
    monkeypatch.setattr(observatory_repath, "SessionLocal", fs_db)
    monkeypatch.setattr(observatory_repath, "ObsSession", data.ObsSession)
    data.set_favorite(obs_session, 7, "a/old.mp3", True)

    data.follow_rename(str(root / "a" / "old.mp3"), str(root / "a" / "new.mp3"))

    obs_session.expire_all()
    assert [p for p, _ in data.favorites(obs_session, 7)] == ["a/new.mp3"]
