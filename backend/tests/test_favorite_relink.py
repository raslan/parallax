import os
import unicodedata
from datetime import datetime

import pytest
from sqlalchemy.orm import sessionmaker

from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibFavorite
from app.models.settings import set_setting
from app.services import favorite_relink, fs_watcher, scanner
from app.services import observatory_data as data
from app.services.byte_hash import compute_byte_hash
from app.services.folder_journal import JOURNAL_KEY
from tests.obs_helpers import add_files, add_folder

WHEN = datetime(2025, 3, 4, 5, 6, 7)


class Lib:
    def __init__(self, Session, obs, root):
        self.Session, self.obs, self.root = Session, obs, root
        self.id = add_folder(Session, str(root), "lib")

    def write(self, rel, content=b"the picture", index=True):
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        if index:
            kind = "video" if rel.endswith(".mp4") else "image"
            add_files(self.Session, self.id, [(rel, kind)], **{rel: {}})
            self._set_size(str(path), len(content))
        return path

    def _set_size(self, path, size):
        from app.models.file import File
        from app.models.image import ImageFile

        with self.Session() as db:
            for model in (File, ImageFile):
                db.query(model).filter(model.path == path).update({"size": size})
            db.commit()

    def star(self, rel):
        data.set_favorite(self.obs, self.id, rel, True, str(self.root / rel))
        row = self.obs.get(ObsLibFavorite, (self.id, rel))
        row.created_at = WHEN
        self.obs.commit()

    def stars(self):
        self.obs.expire_all()
        return sorted(r.rel_path for r in self.obs.query(ObsLibFavorite))


@pytest.fixture
def lib(fs_db, obs_db, tmp_path, monkeypatch):
    sessions = sessionmaker(bind=obs_db.get_bind())
    for module in (data, favorite_relink):
        monkeypatch.setattr(module, "ObsSession", sessions)
    monkeypatch.setattr(data, "SessionLocal", fs_db)
    root = tmp_path / "lib"
    root.mkdir()
    return Lib(fs_db, obs_db, root)


def _moved(lib, old, new, content=b"the picture"):
    lib.write(old, content)
    lib.star(old)
    (lib.root / old).unlink()
    lib.write(new, content)


def test_renamed_file_gets_the_star_with_its_date(lib):
    _moved(lib, "a.jpg", "b.jpg")

    assert favorite_relink.relink_favorites(lib.id) == 1
    assert lib.stars() == ["b.jpg"]
    assert lib.obs.get(ObsLibFavorite, (lib.id, "b.jpg")).created_at == WHEN
    assert favorite_relink.relink_favorites(lib.id) == 0


def test_moved_to_another_folder(lib):
    nfd = unicodedata.normalize("NFD", "é.jpg")
    _moved(lib, "a.jpg", f"deep/er/{nfd}")

    assert favorite_relink.relink_favorites(lib.id) == 1
    assert lib.stars() == ["deep/er/é.jpg"]


def test_same_name_wins_among_copies(lib):
    _moved(lib, "old/x.jpg", "a.jpg")
    lib.write("z/x.jpg")

    assert favorite_relink.relink_favorites(lib.id) == 1
    assert lib.stars() == ["z/x.jpg"]


def test_first_by_path_among_other_names(lib):
    _moved(lib, "x.jpg", "c.jpg")
    lib.write("b.jpg")

    assert favorite_relink.relink_favorites(lib.id) == 1
    assert lib.stars() == ["b.jpg"]


def test_already_starred_copy_is_not_taken(lib):
    lib.write("kept.jpg")
    lib.star("kept.jpg")
    lib.write("a.jpg")
    lib.star("a.jpg")
    (lib.root / "a.jpg").unlink()

    assert favorite_relink.relink_favorites(lib.id) == 0
    assert lib.stars() == ["a.jpg", "kept.jpg"]


def test_two_lost_stars_take_two_copies(lib):
    for name in ("a.jpg", "b.jpg"):
        lib.write(name)
        lib.star(name)
        (lib.root / name).unlink()
    lib.write("c.jpg")
    lib.write("d.jpg")

    assert favorite_relink.relink_favorites(lib.id) == 2
    assert lib.stars() == ["c.jpg", "d.jpg"]


@pytest.mark.parametrize("content", [b"the pictur3", b"the pic"])
def test_no_match_leaves_the_star(lib, content):
    lib.write("a.jpg")
    lib.star("a.jpg")
    (lib.root / "a.jpg").unlink()
    lib.write("b.jpg", content)

    assert favorite_relink.relink_favorites(lib.id) == 0
    assert lib.stars() == ["a.jpg"]


def test_empty_files_are_never_matched(lib):
    _moved(lib, "a.jpg", "b.jpg", content=b"")

    assert favorite_relink.relink_favorites(lib.id) == 0
    assert lib.stars() == ["a.jpg"]


def test_a_file_outside_the_library_folder_is_not_taken(lib, tmp_path):
    lib.write("a.jpg")
    lib.star("a.jpg")
    (lib.root / "a.jpg").unlink()
    other = tmp_path / "LIB"  # LIKE would match it: SQLite's is case-blind
    other.mkdir()
    (other / "a.jpg").write_bytes(b"the picture")
    add_files(lib.Session, add_folder(lib.Session, str(other), "other"), [("a.jpg", "image")])

    assert favorite_relink.relink_favorites(lib.id) == 0
    assert lib.stars() == ["a.jpg"]


def test_missing_library_folder_relinks_nothing(lib):
    _moved(lib, "a.jpg", "b.jpg")
    os.rename(lib.root, f"{lib.root}-unmounted")

    assert favorite_relink.relink_favorites(lib.id) == 0
    assert lib.stars() == ["a.jpg"]


def test_only_same_size_files_are_hashed(lib, monkeypatch):
    lib.write("present.jpg", b"elsewise")
    lib.star("present.jpg")
    _moved(lib, "a.jpg", "b.jpg")
    lib.write("big.jpg", b"a much longer picture")
    hashed = []

    def spy(path):
        hashed.append(os.path.basename(path))
        return compute_byte_hash(path)

    monkeypatch.setattr(data, "compute_byte_hash", spy)

    assert favorite_relink.relink_favorites(lib.id) == 1
    assert hashed == ["b.jpg"]


def _journal(lib):
    with lib.Session() as db:
        moves = f'{{"dirs": {{"{lib.root}/x": "{lib.root}/y"}}}}'
        set_setting(db, JOURNAL_KEY, moves)


def _merge_job(lib):
    with lib.Session() as db:
        settings = f'{{"folder_id": {lib.id}, "source": "x", "dest": "y"}}'
        db.add(Job(type=JobType.FOLDER_MERGE, status=JobStatus.PENDING, settings=settings))
        db.commit()


@pytest.mark.parametrize("unfinished", [_journal, _merge_job])
def test_an_unfinished_folder_change_holds_the_stars(lib, unfinished):
    _moved(lib, "a.jpg", "b.jpg")
    unfinished(lib)

    assert favorite_relink.relink_favorites(lib.id) == 0
    assert lib.stars() == ["a.jpg"]


def test_relink_never_raises(lib, monkeypatch):
    def broken():
        raise RuntimeError("no database")

    monkeypatch.setattr(favorite_relink.database, "SessionLocal", broken)
    assert favorite_relink.relink_favorites(lib.id) == 0


def _video_library(lib):
    with lib.Session() as db:
        row = db.query(Library).one()
        row.folder_id = lib.id
        db.commit()
        return row.id


def test_watcher_apply_relinks(lib):
    lib.write("a.mp4")
    lib.star("a.mp4")
    library_id = _video_library(lib)
    os.rename(lib.root / "a.mp4", lib.root / "b.mp4")
    lib.write("new.mp4", b"another video, starred by hand", index=False)
    data.set_favorite(lib.obs, lib.id, "new.mp4", True)

    assert fs_watcher._apply("video", library_id, frozenset())

    assert lib.stars() == ["b.mp4", "new.mp4"]
    lib.obs.expire_all()
    assert lib.obs.get(ObsLibFavorite, (lib.id, "new.mp4")).byte_hash is not None


def test_scan_relinks(lib, probes):
    lib.write("a.mp4")
    lib.star("a.mp4")
    library_id = _video_library(lib)
    os.rename(lib.root / "a.mp4", lib.root / "b.mp4")

    scanner.scan_library(library_id)

    assert lib.stars() == ["b.mp4"]


def test_fingerprint_does_not_overwrite_a_newer_one(lib, monkeypatch):
    lib.write("a.jpg", index=False)
    data.set_favorite(lib.obs, lib.id, "a.jpg", True)
    real = data.fingerprint

    def raced(path):
        lib.obs.get(ObsLibFavorite, (lib.id, "a.jpg")).size = 99
        lib.obs.commit()
        return real(path)

    monkeypatch.setattr(data, "fingerprint", raced)

    assert data.fingerprint_favorites(lib.id) == 0
    assert lib.obs.get(ObsLibFavorite, (lib.id, "a.jpg")).size == 99


def test_one_broken_folder_does_not_stop_the_rest(lib, tmp_path, monkeypatch):
    other = tmp_path / "other"
    other.mkdir()
    (other / "a.jpg").write_bytes(b"x")
    other_id = add_folder(lib.Session, str(other), "other")
    data.set_favorite(lib.obs, other_id, "a.jpg", True)
    real = data._fingerprint_folder

    def broken_first(folder_id, root):
        if folder_id == lib.id:
            raise RuntimeError("broken")
        return real(folder_id, root)

    monkeypatch.setattr(data, "_fingerprint_folder", broken_first)

    assert data.fingerprint_favorites() == 1


def test_imported_choices_are_fingerprinted(lib, monkeypatch):
    from app import compat

    seen = []
    monkeypatch.setattr(compat, "import_observatory_choices", lambda *a, **k: seen.append("import"))
    monkeypatch.setattr(compat, "adopt_flat_originals", lambda *a: 0)
    monkeypatch.setattr(data, "fingerprint_favorites", lambda fid: seen.append(fid))
    monkeypatch.setattr(compat.threading, "Thread", _Inline)

    compat.for_new_folder(lib.id, str(lib.root))

    assert seen == ["import", lib.id]


class _Inline:
    def __init__(self, target, **_):
        self.start = target


def test_a_library_of_no_folder_is_left_alone(lib):
    with lib.Session() as db:
        db.query(LibraryFolder).delete()
        db.commit()

    assert favorite_relink.relink_favorites(lib.id) == 0
