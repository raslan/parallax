import os
import shutil
import unicodedata
from datetime import datetime
from functools import partial

import pytest
from sqlalchemy import event
from sqlalchemy.orm import sessionmaker

from app.api import downloads
from app.models.download import Download
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibFavorite
from app.models.settings import set_setting
from app.services import (
    favorite_relink,
    fs_watcher,
    observatory_repath,
    organize_files,
    originals,
    scanner,
    show_health,
    show_review,
)
from app.services import observatory_data as data
from app.services.byte_hash import compute_byte_hash
from app.services.common import replace_source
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
    for module in (data, favorite_relink, observatory_repath):
        monkeypatch.setattr(module, "ObsSession", sessions)
    monkeypatch.setattr(observatory_repath, "SessionLocal", fs_db)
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
    lib.write("old/keeper.jpg", b"stays")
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


@pytest.mark.media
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


def _by_originals(lib, path):
    with lib.Session() as db:
        originals.back_up(db, "image", str(path))


def _by_organize_file(lib, path):
    assert organize_files.delete_files(str(lib.root), [str(path)])["failed"] == []


def _by_organize_folder(lib, path):
    organize_files.delete_folder(str(lib.root), str(path.parent))


def _by_show(lib, path):
    show_health.remove_files(str(path))


def _by_show_review(lib, path):
    show_review._remove_leftovers(str(path), [])


def _by_download(lib, path):
    with lib.Session() as db:
        row = Download(url="u", output_dir=str(path.parent), output_path=str(path))
        db.add(row)
        db.commit()
        downloads.cancel_download_route(row.id, delete_file=True, db=db)


@pytest.mark.parametrize(
    "delete",
    [
        _by_originals,
        _by_organize_file,
        _by_organize_folder,
        _by_show,
        _by_show_review,
        _by_download,
    ],
)
def test_a_star_of_a_file_parallax_deleted_is_not_passed_to_a_copy(lib, delete):
    path = lib.write("d/a.jpg")
    lib.write("d/keeper.jpg", b"stays")  # an emptied folder would hold the star anyway
    lib.write("copy.jpg")
    lib.star("d/a.jpg")

    delete(lib, path)

    assert not path.exists()
    assert favorite_relink.relink_favorites(lib.id) == 0
    assert lib.stars() == ["d/a.jpg"]


def test_a_folder_delete_leaves_its_lookalike_neighbour_alone(lib):
    for rel in ("d/a.jpg", "D/a.jpg", "dd.jpg"):
        lib.write(rel, index=False)
        lib.star(rel)

    data.forget_fingerprints(str(lib.root / "d"))

    lib.obs.expire_all()
    cleared = {r.rel_path for r in lib.obs.query(ObsLibFavorite) if r.byte_hash is None}
    assert cleared == {"d/a.jpg"}


def test_a_restored_file_is_fingerprinted_again(lib):
    path = lib.write("a.jpg")
    lib.star("a.jpg")
    with lib.Session() as db:
        record = originals.back_up(db, "image", str(path))
        originals.put_back(db, record)

    assert data.fingerprint_favorites(lib.id) == 1


def test_a_replaced_file_keeps_its_star(lib, tmp_path):
    path = lib.write("a.jpg")
    lib.star("a.jpg")
    tmp = tmp_path / "made.tmp"
    tmp.write_bytes(b"the compressed picture")

    keep = partial(originals.keep_aside, lib.Session, "image")
    assert replace_source(str(tmp), str(path), str(lib.root / "a.png"), keep) is None

    assert lib.stars() == ["a.png"]
    assert data.fingerprint_favorites(lib.id) == 1


def test_a_delete_during_a_relink_is_honoured(lib, monkeypatch):
    _moved(lib, "a.jpg", "b.jpg")
    real = data.fingerprint

    def deleted_meanwhile(path):
        data.forget_fingerprints(str(lib.root / "a.jpg"))
        return real(path)

    monkeypatch.setattr(data, "fingerprint", deleted_meanwhile)

    assert favorite_relink.relink_favorites(lib.id) == 0
    assert lib.stars() == ["a.jpg"]


def test_forgetting_never_raises(lib, monkeypatch):
    def broken():
        raise RuntimeError("no database")

    monkeypatch.setattr(data, "SessionLocal", broken)
    data.forget_fingerprints(str(lib.root / "a.jpg"))


@pytest.mark.parametrize("rel", ["drive/a.jpg", "drive/deep/a.jpg"])
def test_an_empty_mount_point_holds_its_stars(lib, rel):
    lib.write(rel)
    lib.star(rel)
    shutil.rmtree(lib.root / "drive")
    (lib.root / "drive").mkdir()
    lib.write("copy.jpg")

    assert favorite_relink.relink_favorites(lib.id) == 0
    assert lib.stars() == [rel]


def test_an_unlistable_folder_holds_its_stars(lib, monkeypatch):
    lib.write("drive/keeper.jpg", b"stays")
    _moved(lib, "drive/a.jpg", "copy.jpg")
    real = os.listdir

    def stale(path):
        if str(path).endswith("drive"):
            raise OSError("stale handle")
        return real(path)

    monkeypatch.setattr(data.os, "listdir", stale)

    assert favorite_relink.relink_favorites(lib.id) == 0
    assert lib.stars() == ["drive/a.jpg"]


def test_a_link_to_a_drive_that_is_away_holds_its_star(lib, tmp_path):
    lib.write("a.jpg")
    lib.star("a.jpg")
    (lib.root / "a.jpg").unlink()
    (lib.root / "a.jpg").symlink_to(tmp_path / "away" / "a.jpg")
    lib.write("copy.jpg")

    assert favorite_relink.relink_favorites(lib.id) == 0


def test_a_lost_star_is_looked_up_on_disk_only(lib, monkeypatch):
    mixed = f"{unicodedata.normalize('NFD', 'é')}/ü.jpg"
    lib.write(mixed, index=False)

    def no_database():
        raise AssertionError("the file tables were read")

    monkeypatch.setattr(data, "SessionLocal", no_database)

    assert data.disk_path(str(lib.root), "é/ü.jpg") == str(lib.root / mixed)
    assert data.disk_path(str(lib.root), "é/gone.jpg") is None


def test_same_names_are_matched_before_other_names(lib):
    for name in ("a.jpg", "x.jpg"):
        lib.write(name)
        lib.star(name)
        (lib.root / name).unlink()
    lib.write("b/x.jpg")

    assert favorite_relink.relink_favorites(lib.id) == 1
    assert lib.stars() == ["a.jpg", "b/x.jpg"]


def test_a_library_of_no_folder_is_left_alone(lib):
    with lib.Session() as db:
        db.query(LibraryFolder).delete()
        db.commit()

    assert favorite_relink.relink_favorites(lib.id) == 0


@pytest.mark.parametrize("new", ["new/a.jpg", "a.jpg"])
def test_an_emptied_folder_gives_the_star_to_the_same_name(lib, new):
    _moved(lib, "old/a.jpg", new)

    assert favorite_relink.relink_favorites(lib.id) == 1
    assert lib.stars() == [new]


def test_the_periodic_check_retries_with_nothing_changed(lib, monkeypatch):
    lib.write("keeper.jpg", b"stays")
    # The catalogue already matches the disk, as after a skipped or held relink.
    lib.write("a.jpg", index=False)
    lib.star("a.jpg")
    (lib.root / "a.jpg").unlink()
    lib.write("b.jpg")
    monkeypatch.setattr(fs_watcher, "_apply", lambda *a: True)

    fs_watcher.reconcile_all()

    assert lib.stars() == ["b.jpg"]


def test_a_relink_tells_open_pages(lib):
    from app.models.image import ImageFile

    _moved(lib, "a.jpg", "b.jpg")
    old = datetime(2020, 1, 1)
    with lib.Session() as db:
        db.query(ImageFile).update({"updated_at": old})
        db.commit()

    favorite_relink.relink_favorites(lib.id)

    with lib.Session() as db:
        touched = [r.path for r in db.query(ImageFile).filter(ImageFile.updated_at > old)]
    assert touched == [str(lib.root / "b.jpg")]


def test_a_delete_loads_no_stars(lib):
    for rel in ("d_/a.jpg", "dx/a.jpg", "d_.jpg", "d_0.jpg", "d_/deep/b.jpg"):
        lib.write(rel, index=False)
        lib.star(rel)
    lib.obs.expunge_all()
    loaded = []

    def count(*_):
        loaded.append(1)

    event.listen(ObsLibFavorite, "load", count)
    try:
        data.forget_fingerprints(str(lib.root / "d_"))
    finally:
        event.remove(ObsLibFavorite, "load", count)

    assert loaded == []
    cleared = {r.rel_path for r in lib.obs.query(ObsLibFavorite) if r.byte_hash is None}
    assert cleared == {"d_/a.jpg", "d_/deep/b.jpg"}


def test_a_stub_is_dropped_when_a_file_is_renamed_onto_it(lib):
    lib.write("b.jpg")
    lib.star("b.jpg")
    organize_files.delete_files(str(lib.root), [str(lib.root / "b.jpg")])
    lib.write("a.jpg", b"unrelated")
    os.rename(lib.root / "a.jpg", lib.root / "b.jpg")

    data.follow_rename(str(lib.root / "a.jpg"), str(lib.root / "b.jpg"))

    assert lib.stars() == []
