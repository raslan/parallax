import json
import os
import shutil
import unicodedata

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker

from app import observatory_db
from app.api import audio_compress, compress
from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.download import Download, DownloadStatus
from app.models.file import File
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibFavorite
from app.models.settings import Setting, set_setting
from app.models.show import Show
from app.services import (
    audio_scanner,
    folder_ops,
    fs_watcher,
    image_scanner,
    scanner,
    show_sync,
)
from app.services.folder_paths import PathMap


@pytest.fixture
def obs(obs_db, monkeypatch):
    factory = sessionmaker(bind=obs_db.get_bind())
    monkeypatch.setattr(folder_ops, "ObsSession", factory)
    return factory


@pytest.fixture
def db(fs_db):
    with fs_db() as session:
        yield session


def _library(db, obs, root, sub="old", stored=None):
    """A video library over `root` (spelled `stored`) holding one starred file in `sub`."""
    stored = str(stored or root)
    (root / sub).mkdir(parents=True)
    (root / sub / "a.mp4").write_bytes(b"x")
    folder = LibraryFolder(name="lib", path=stored)
    db.add(folder)
    db.flush()
    lib = Library(name="lib", path=stored, folder_id=folder.id)
    db.add(lib)
    db.flush()
    row = File(library_id=lib.id, path=f"{stored}/{sub}/a.mp4", filename="a.mp4")
    db.add(row)
    db.commit()
    with obs() as session:
        rel = unicodedata.normalize("NFC", f"{sub}/a.mp4")
        session.add(ObsLibFavorite(folder_id=folder.id, rel_path=rel))
        session.commit()
    return folder, lib, row.id


def _paths(db):
    db.expire_all()
    return [p for (p,) in db.query(File.path).order_by(File.id)]


def _stars(obs):
    with obs() as session:
        return [r for (r,) in session.query(ObsLibFavorite.rel_path)]


def _journal(db):
    db.expire_all()
    return db.get(Setting, folder_ops.JOURNAL_KEY)


def _fails(*_args, **_kwargs):
    raise OperationalError("x", {}, Exception("disk I/O error"))


def _refused(db, folder, rel, name, status, code):
    with pytest.raises(folder_ops.FolderOpError) as caught:
        folder_ops.rename_folder(db, folder, rel, name)
    assert (caught.value.status, caught.value.code) == (status, code)


def test_rename_moves_disk_records_and_star(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, row_id = _library(db, obs, root)
    assert folder_ops.rename_folder(db, folder, "old", "new") == "new"
    assert (root / "new" / "a.mp4").is_file()
    assert not (root / "old").exists()
    assert _paths(db) == [f"{root}/new/a.mp4"]
    assert db.get(File, row_id) is not None
    assert _stars(obs) == ["new/a.mp4"]
    assert _journal(db) is None


def test_taken_name_is_409_folder_exists_and_changes_nothing(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    (root / "new").mkdir()
    _refused(db, folder, "old", "new", 409, "folder_exists")
    assert (root / "old" / "a.mp4").is_file()
    assert _paths(db) == [f"{root}/old/a.mp4"]
    assert _stars(obs) == ["old/a.mp4"]


@pytest.mark.parametrize(
    ("rel", "name"),
    [
        ("", "new"),
        ("old", ""),
        ("old", "a/b"),
        ("old", ".x"),
        ("old", "_originals"),
        ("_originals", "new"),
        ("../m", "new"),
    ],
)
def test_top_folder_and_bad_names_are_refused(db, obs, tmp_path, rel, name):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    (root / "_originals").mkdir()
    _refused(db, folder, rel, name, 400, "invalid")
    assert (root / "old" / "a.mp4").is_file()


def test_missing_folder_is_404(db, obs, tmp_path):
    folder, _, _ = _library(db, obs, tmp_path / "m")
    _refused(db, folder, "nope", "new", 404, "not_found")


def test_a_symlinked_folder_is_refused(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    (root / "link").symlink_to(root / "old")
    _refused(db, folder, "link", "new", 400, "invalid")


def test_os_refusal_is_400_os_error(db, obs, tmp_path, monkeypatch):
    folder, _, _ = _library(db, obs, tmp_path / "m")

    def refuse(*_args):
        raise OSError(30, "Read-only file system")

    monkeypatch.setattr(os, "rename", refuse)
    with pytest.raises(folder_ops.FolderOpError) as caught:
        folder_ops.rename_folder(db, folder, "old", "new")
    assert (caught.value.status, caught.value.code) == (400, "os_error")
    assert str(caught.value) == "Read-only file system"
    assert _journal(db) is None


def test_busy_library_is_409(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, lib, _ = _library(db, obs, root)
    db.add(Job(type=JobType.SCAN, status=JobStatus.PENDING, library_id=lib.id))
    db.commit()
    _refused(db, folder, "old", "new", 409, "folder_busy")
    assert (root / "old").is_dir()


def test_job_of_another_kind_with_same_library_id_does_not_block(db, obs, tmp_path):
    folder, lib, _ = _library(db, obs, tmp_path / "m")
    db.add(Job(type=JobType.AUDIO_SCAN, status=JobStatus.RUNNING, library_id=lib.id))
    db.commit()
    assert folder_ops.rename_folder(db, folder, "old", "new") == "new"


@pytest.mark.parametrize("busy", ["download", "show"])
def test_download_or_show_sync_into_the_folder_is_409(db, obs, tmp_path, monkeypatch, busy):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    if busy == "download":
        db.add(Download(url="u", status=DownloadStatus.RUNNING, output_dir=f"{root}/old/in"))
    else:
        show = Show(name="s", folder=f"{root}/old/s")
        db.add(show)
        db.flush()
        monkeypatch.setattr(show_sync, "_active", {show.id})
    db.commit()
    _refused(db, folder, "old", "new", 409, "folder_busy")


def test_case_only_rename_is_allowed(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    lexists, samefile = os.path.lexists, os.path.samefile

    def real(path):
        parent, name = os.path.split(path)
        try:
            found = [n for n in os.listdir(parent) if n.lower() == name.lower()]
        except OSError:
            return path
        return os.path.join(parent, found[0]) if found else path

    monkeypatch.setattr(os.path, "lexists", lambda p: lexists(real(p)))
    monkeypatch.setattr(os.path, "samefile", lambda a, b: samefile(real(a), real(b)))
    assert folder_ops.rename_folder(db, folder, "old", "Old") == "Old"
    assert os.listdir(root) == ["Old"]
    assert _paths(db) == [f"{root}/Old/a.mp4"]


def test_nfd_folder_on_disk_found_by_nfc_request(db, obs, tmp_path):
    root = tmp_path / "m"
    nfd = unicodedata.normalize("NFD", "Café")
    folder, _, _ = _library(db, obs, root, sub=nfd)
    nfc = unicodedata.normalize("NFC", nfd)
    assert folder_ops.rename_folder(db, folder, nfc, "new") == "new"
    assert _paths(db) == [f"{root}/new/a.mp4"]
    assert _stars(obs) == ["new/a.mp4"]


def test_library_added_through_a_symlink_is_rewritten(db, obs, tmp_path):
    root = tmp_path / "m"
    link = tmp_path / "link"
    link.symlink_to(root)
    folder, _, _ = _library(db, obs, root, stored=link)
    # Another kind of the same folder, added under its real path.
    images = ImageLibrary(name="i", path=str(root), folder_id=folder.id)
    db.add(images)
    db.flush()
    db.add(
        ImageFile(
            library_id=images.id,
            path=f"{root}/old/p.jpg",
            filename="p.jpg",
            extension=".jpg",
            size=1,
        )
    )
    db.commit()
    folder_ops.rename_folder(db, folder, "old", "new")
    assert _paths(db) == [f"{link}/new/a.mp4"]
    assert [p for (p,) in db.query(ImageFile.path)] == [f"{root}/new/p.jpg"]
    assert _stars(obs) == ["new/a.mp4"]


def test_a_nested_library_added_through_a_symlink_follows(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    (root / "old" / "in").mkdir()
    alias = tmp_path / "alias"
    alias.symlink_to(root / "old" / "in")
    nested = ImageLibrary(name="i", path=str(alias))
    db.add(nested)
    db.commit()
    folder_ops.rename_folder(db, folder, "old", "new")
    db.expire_all()
    assert nested.path == f"{os.path.realpath(root)}/new/in"


def test_database_failure_puts_the_folder_back(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    monkeypatch.setattr(folder_ops, "repath_observatory", _fails)
    with pytest.raises(OperationalError):
        folder_ops.rename_folder(db, folder, "old", "new")
    assert (root / "old" / "a.mp4").is_file()
    assert not (root / "new").exists()
    assert _paths(db) == [f"{root}/old/a.mp4"]
    assert _stars(obs) == ["old/a.mp4"]
    assert _journal(db) is None


def test_observatory_commit_failure_keeps_the_rename_and_the_journal(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(obs.class_, "commit", _fails)
        _refused(db, folder, "old", "new", 500, "observatory_failed")
    assert (root / "new" / "a.mp4").is_file()
    assert _paths(db) == [f"{root}/new/a.mp4"]
    assert _stars(obs) == ["old/a.mp4"]
    assert _journal(db) is not None
    folder_ops.recover(db)
    assert _stars(obs) == ["new/a.mp4"]
    assert _paths(db) == [f"{root}/new/a.mp4"]
    assert _journal(db) is None


def _on_an_unmounted_drive(db, tmp_path):
    """A change inside a second library folder whose mount point is empty."""
    away = tmp_path / "away"
    away.mkdir()
    db.add(LibraryFolder(name="away", path=str(away)))
    db.commit()
    return PathMap(dirs={f"{away}/a": f"{away}/b"})


@pytest.mark.parametrize("how", ["deleted", "renamed"])
def test_recover_drops_a_folder_that_is_really_gone(db, obs, tmp_path, how):
    root = tmp_path / "m"
    _library(db, obs, root)
    (root / "keep").mkdir()
    folder_ops.write_journal(db, PathMap(dirs={f"{root}/old": f"{root}/new"}))
    if how == "deleted":
        shutil.rmtree(root / "old")
    else:
        (root / "old").rename(root / "elsewhere")
    folder_ops.recover(db)
    assert _journal(db) is None
    assert _paths(db) == [f"{root}/old/a.mp4"]


def test_recover_keeps_the_journal_when_the_library_root_is_missing(db, obs, tmp_path):
    root = tmp_path / "m"
    _interrupted(db, obs, root)
    root.rename(tmp_path / "unplugged")
    folder_ops.recover(db)
    assert _journal(db) is not None


def test_recover_drops_only_the_entries_that_are_gone(db, obs, tmp_path):
    root = tmp_path / "m"
    _library(db, obs, root)
    away = _on_an_unmounted_drive(db, tmp_path)
    folder_ops.write_journal(db, PathMap(dirs={f"{root}/gone": f"{root}/new", **away.dirs}))
    folder_ops.recover(db)
    assert json.loads(_journal(db).value)["dirs"] == dict(away.dirs)


def test_a_link_into_a_deleted_folder_goes_with_it(db, obs, tmp_path):
    root = tmp_path / "m"
    _library(db, obs, root)
    (root / "keep").mkdir()
    (root / "old" / "in").mkdir()
    alias = tmp_path / "alias"
    alias.symlink_to(root / "old" / "in")
    db.add(ImageLibrary(name="i", path=str(alias)))
    db.commit()
    folder_ops.write_journal(
        db, PathMap(dirs={f"{root}/old": f"{root}/new", str(alias): f"{root}/new/in"})
    )
    shutil.rmtree(root / "old")
    folder_ops.recover(db)
    assert _journal(db) is None


def test_the_refusal_after_the_main_commit_names_observatory(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    monkeypatch.setattr(obs.class_, "commit", _fails)
    _refused(db, folder, "old", "new", 500, "observatory_failed")
    with pytest.raises(folder_ops.FolderOpError, match="Observatory") as caught:
        folder_ops.rename_folder(db, folder, "new", "other")
    assert caught.value.code == "folder_busy"
    assert "reconnect" not in str(caught.value)


@pytest.mark.parametrize(("watched", "busy"), [("", True), ("old", True), ("keep", False)])
def test_a_waveform_job_in_the_folder_is_busy(db, obs, tmp_path, watched, busy):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    (root / "keep").mkdir()
    settings = json.dumps({"library_id": folder.id, "folder": watched})
    db.add(Job(type=JobType.OBSERVATORY_PEAKS, status=JobStatus.RUNNING, settings=settings))
    db.commit()
    if busy:
        _refused(db, folder, "old", "new", 409, "folder_busy")
    else:
        assert folder_ops.rename_folder(db, folder, "old", "new") == "new"


@pytest.mark.parametrize("touched", [True, False])
def test_removing_a_library_folder_drops_the_journal_that_touches_it(lib_env, obs, touched):
    root = lib_env.root / "m"
    other = lib_env.root / "other"
    other.mkdir()
    with lib_env.Session() as db:
        folder, _, _ = _library(db, obs, root)
        second = LibraryFolder(name="o", path=str(other))
        db.add(second)
        db.commit()
        removed = folder.id if touched else second.id
        folder_ops.write_journal(db, PathMap(dirs={f"{root}/old": f"{root}/new"}))
    assert lib_env.client.delete(f"/api/library-folders/{removed}").status_code == 204
    with lib_env.Session() as db:
        assert (db.get(Setting, folder_ops.JOURNAL_KEY) is None) is touched
        folder_ops.clear_journal(db)


def test_a_repeating_integrity_error_says_how_to_get_out(db, obs, tmp_path, caplog):
    root = tmp_path / "m"
    _interrupted(db, obs, root)
    db.add_all(
        [
            LibraryFolder(name="a", path=f"{root}/old/deep"),
            LibraryFolder(name="b", path=f"{root}/new/deep"),
        ]
    )
    db.commit()
    folder_ops.recover(db)
    assert "remove the library folder" in caplog.text
    assert _journal(db) is not None


def test_an_unfinished_change_is_never_overwritten(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    (root / "other").mkdir()
    pending = _on_an_unmounted_drive(db, tmp_path)
    folder_ops.write_journal(db, pending)
    with pytest.raises(folder_ops.FolderOpError, match="reconnect") as caught:
        folder_ops.rename_folder(db, folder, "other", "new")
    assert (caught.value.status, caught.value.code) == (409, "folder_busy")
    assert json.loads(_journal(db).value)["dirs"] == dict(pending.dirs)


def test_integrity_error_is_409_and_the_folder_goes_back(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    # Two removed folders whose stored paths would collide: the second has no folder on disk.
    db.add_all(
        [
            LibraryFolder(name="a", path=f"{root}/old/deep"),
            LibraryFolder(name="b", path=f"{root}/new/deep"),
        ]
    )
    db.commit()
    _refused(db, folder, "old", "new", 409, "folder_exists")
    assert (root / "old" / "a.mp4").is_file()
    assert _paths(db) == [f"{root}/old/a.mp4"]
    assert _journal(db) is None


def test_journal_carries_every_path_map_field(db):
    moves = PathMap(
        dirs={"/a": "/b"},
        files={"/c": "/d"},
        folders={"/e": "/f"},
        fresh=frozenset({"/g"}),
    )
    folder_ops.write_journal(db, moves)
    assert folder_ops.read_journal(_journal(db).value) == moves
    folder_ops.clear_journal(db)
    assert _journal(db) is None


def test_recover_finishes_an_interrupted_rename(db, obs, tmp_path):
    root = tmp_path / "m"
    _library(db, obs, root)
    folder_ops.write_journal(db, PathMap(dirs={f"{root}/old": f"{root}/new"}))
    os.rename(root / "old", root / "new")
    folder_ops.recover(db)
    assert _paths(db) == [f"{root}/new/a.mp4"]
    assert _stars(obs) == ["new/a.mp4"]
    assert _journal(db) is None


def test_recover_discards_one_that_never_moved(db, obs, tmp_path):
    root = tmp_path / "m"
    _library(db, obs, root)
    folder_ops.write_journal(db, PathMap(dirs={f"{root}/old": f"{root}/new"}))
    folder_ops.recover(db)
    assert _paths(db) == [f"{root}/old/a.mp4"]
    assert _stars(obs) == ["old/a.mp4"]
    assert _journal(db) is None


def _interrupted(db, obs, root):
    """A library whose folder was renamed on disk with the records still to follow."""
    made = _library(db, obs, root)
    folder_ops.write_journal(db, PathMap(dirs={f"{root}/old": f"{root}/new"}))
    os.rename(root / "old", root / "new")
    return made


def _unplugged(db, obs, root):
    """The same, on a drive that is no longer mounted: an empty mount point."""
    made = _interrupted(db, obs, root)
    root.rename(root.with_name("unplugged"))
    root.mkdir()
    return made


def _raiser(error):
    def fail(*_args, **_kwargs):
        raise error

    return fail


@pytest.mark.parametrize(
    "error",
    [OperationalError("x", {}, Exception("locked")), PermissionError(13, "no"), KeyError("k")],
)
def test_recover_commits_main_and_keeps_the_journal_for_observatory(
    db, obs, tmp_path, monkeypatch, caplog, error
):
    root = tmp_path / "m"
    _interrupted(db, obs, root)
    with monkeypatch.context() as patch:
        patch.setattr(folder_ops, "repath_observatory", _raiser(error))
        folder_ops.recover(db)
    assert "folder change" in caplog.text
    assert _paths(db) == [f"{root}/new/a.mp4"]
    assert _stars(obs) == ["old/a.mp4"]
    assert "committed" in json.loads(_journal(db).value)
    folder_ops.recover(db)
    assert _stars(obs) == ["new/a.mp4"]
    assert _journal(db) is None


def test_recover_keeps_the_journal_when_neither_path_is_there(db, obs, tmp_path):
    root = tmp_path / "m"
    _unplugged(db, obs, root)
    folder_ops.recover(db)
    assert _paths(db) == [f"{root}/old/a.mp4"]
    assert _journal(db) is not None
    root.rmdir()
    root.with_name("unplugged").rename(root)
    folder_ops.recover(db)
    assert _paths(db) == [f"{root}/new/a.mp4"]
    assert _journal(db) is None


def test_recover_commits_only_what_moved(db, obs, tmp_path):
    root = tmp_path / "m"
    _, lib, _ = _library(db, obs, root)
    (root / "other").mkdir()
    db.add(File(library_id=lib.id, path=f"{root}/other/b.mp4", filename="b.mp4"))
    db.commit()
    folder_ops.write_journal(
        db, PathMap(dirs={f"{root}/old": f"{root}/new", f"{root}/other": f"{root}/elsewhere"})
    )
    os.rename(root / "old", root / "new")
    folder_ops.recover(db)
    assert _paths(db) == [f"{root}/new/a.mp4", f"{root}/other/b.mp4"]
    assert _journal(db) is None


def test_recover_counts_a_link_into_the_moved_folder_as_moved(db, obs, tmp_path):
    root = tmp_path / "m"
    _library(db, obs, root)
    (root / "old" / "in").mkdir()
    alias = tmp_path / "alias"
    alias.symlink_to(root / "old" / "in")
    nested = ImageLibrary(name="i", path=str(alias))
    db.add(nested)
    db.commit()
    folder_ops.write_journal(
        db, PathMap(dirs={f"{root}/old": f"{root}/new", str(alias): f"{root}/new/in"})
    )
    os.rename(root / "old", root / "new")
    folder_ops.recover(db)
    db.expire_all()
    assert nested.path == f"{root}/new/in"


def test_a_committed_change_rolls_forward_over_a_recreated_folder(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(obs.class_, "commit", _fails)
        _refused(db, folder, "old", "new", 500, "observatory_failed")
    (root / "old").mkdir()
    folder_ops.recover(db)
    assert _stars(obs) == ["new/a.mp4"]
    assert _journal(db) is None


@pytest.mark.parametrize("value", ["{", "[]", '{"dirs": 3}'])
def test_recover_drops_an_unreadable_journal(db, obs, caplog, value):
    set_setting(db, folder_ops.JOURNAL_KEY, value)
    folder_ops.recover(db)
    assert "folder change" in caplog.text
    assert _journal(db) is None


def test_a_newer_observatory_keeps_the_journal(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    _interrupted(db, obs, root)
    with monkeypatch.context() as patch:
        patch.setattr(observatory_db, "newer_schema", True)
        folder_ops.recover(db)
        assert _paths(db) == [f"{root}/new/a.mp4"]
        assert _journal(db) is not None
    folder_ops.recover(db)
    assert _stars(obs) == ["new/a.mp4"]
    assert _journal(db) is None


def test_rename_under_a_newer_observatory_keeps_the_journal(db, obs, tmp_path, monkeypatch):
    folder, _, _ = _library(db, obs, tmp_path / "m")
    monkeypatch.setattr(observatory_db, "newer_schema", True)
    assert folder_ops.rename_folder(db, folder, "old", "new") == "new"
    assert "committed" in json.loads(_journal(db).value)


def test_a_failed_undo_rolls_forward(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    rename = os.rename

    def one_way(src, dst):
        if str(dst).endswith("/old"):
            raise OSError(16, "Device or resource busy")
        rename(src, dst)

    monkeypatch.setattr(os, "rename", one_way)
    monkeypatch.setattr(folder_ops, "repath_observatory", _fails)
    _refused(db, folder, "old", "new", 500, "observatory_failed")
    assert _paths(db) == [f"{root}/new/a.mp4"]
    assert _journal(db) is not None


def test_a_folder_that_cannot_be_read_is_400_os_error(db, obs, tmp_path, monkeypatch):
    folder, _, _ = _library(db, obs, tmp_path / "m")
    monkeypatch.setattr(os, "listdir", _raiser(PermissionError(13, "Permission denied")))
    _refused(db, folder, "old", "new", 400, "os_error")


def test_nested_libraries_are_rewatched_when_observatory_fails(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    nested = ImageLibrary(name="i", path=f"{root}/old")
    db.add(nested)
    db.commit()
    watched = []
    monkeypatch.setattr(fs_watcher, "watch_library", lambda i, p, kind: watched.append(p))
    monkeypatch.setattr(obs.class_, "commit", _fails)
    _refused(db, folder, "old", "new", 500, "observatory_failed")
    assert watched == [f"{root}/new"]


def test_the_watcher_leaves_an_unfinished_change_alone(db, obs, tmp_path):
    root = tmp_path / "m"
    _, lib, row_id = _unplugged(db, obs, root)
    fs_watcher._apply_video_changes(lib.id, frozenset())
    fs_watcher.reconcile_all()
    assert _paths(db) == [f"{root}/old/a.mp4"]
    assert db.get(File, row_id) is not None


def test_reconcile_retries_the_change_first(db, obs, tmp_path, probes):
    root = tmp_path / "m"
    _, _, row_id = _interrupted(db, obs, root)
    fs_watcher.reconcile_all()
    assert _paths(db) == [f"{root}/new/a.mp4"]
    assert db.get(File, row_id) is not None
    assert _journal(db) is None


@pytest.mark.parametrize("kind", ["video", "image", "audio"])
def test_a_scan_refuses_an_unfinished_change(db, obs, tmp_path, kind):
    root = tmp_path / "m"
    _, video, _ = _unplugged(db, obs, root)
    model, job_type = {
        "video": (Library, JobType.SCAN),
        "image": (ImageLibrary, JobType.IMAGE_SCAN),
        "audio": (AudioLibrary, JobType.AUDIO_SCAN),
    }[kind]
    lib = video
    if kind != "video":
        lib = model(name=kind, path=str(root))
        db.add(lib)
        db.commit()
    job = Job(type=job_type, status=JobStatus.PENDING, library_id=lib.id)
    db.add(job)
    db.commit()
    if kind == "video":
        scanner.scan_library(lib.id)
    elif kind == "image":
        image_scanner.scan_image_library(lib.id, job.id)
    else:
        audio_scanner.scan_audio_library(lib.id, job.id)
    db.expire_all()
    failed = db.query(Job).filter(Job.status == JobStatus.FAILED).one()
    assert "unfinished" in failed.error
    assert _paths(db) == [f"{root}/old/a.mp4"]


@pytest.mark.parametrize(
    "settings",
    [
        {"path": "{root}/old"},
        {"items": [{"video_path": "{root}/old/a.mp4"}]},
        {"video_paths": ["{root}/old/a.mp4"]},
        {"results": {"k": {"video_path": "{root}/old/a.mp4"}}},
        {"results": [{"video_path": "{root}/old/a.mp4"}]},
        {"folders": ["{root}/old/deeper"]},
    ],
)
def test_a_job_working_on_paths_in_the_folder_is_409(db, obs, tmp_path, settings):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    text = json.dumps(settings).replace("{root}", str(root))
    db.add(Job(type=JobType.SUBTITLE_SYNC, status=JobStatus.PENDING, settings=text))
    db.commit()
    _refused(db, folder, "old", "new", 409, "folder_busy")


@pytest.mark.parametrize(
    "settings",
    ["320n", "nudenet:320n", None, '{"video_paths": ["/elsewhere/a.mp4"]}', '{"path": null}'],
)
def test_a_job_elsewhere_does_not_block(db, obs, tmp_path, settings):
    folder, _, _ = _library(db, obs, tmp_path / "m")
    db.add(Job(type=JobType.SUBTITLE_SYNC, status=JobStatus.PENDING, settings=settings))
    db.commit()
    assert folder_ops.rename_folder(db, folder, "old", "new") == "new"


def test_a_compress_job_of_a_parent_folder_does_not_block(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    text = json.dumps({"folders": [str(root)]})
    db.add(Job(type=JobType.COMPRESS, status=JobStatus.RUNNING, library_id=99, settings=text))
    db.commit()
    assert folder_ops.rename_folder(db, folder, "old", "new") == "new"


@pytest.mark.media
@pytest.mark.parametrize("kind", ["video", "audio"])
def test_compress_jobs_record_the_folders_they_work_in(lib_env, monkeypatch, kind):
    module, library, model, url, body = {
        "video": (compress, Library, File, "/api/compress/start", {"codec": "h264", "crf": 23}),
        "audio": (
            audio_compress,
            AudioLibrary,
            AudioFile,
            "/api/audio-compress/start",
            {"codec": "opus", "bitrate": 96},
        ),
    }[kind]

    async def enqueue(*_args):
        pass

    monkeypatch.setattr(module, "enqueue", enqueue)
    monkeypatch.setattr(module, "SessionLocal", lib_env.Session)
    with lib_env.Session() as db:
        ids = []
        for name in ("one", "two"):
            lib = library(name=name, path=f"/m/{name}")
            db.add(lib)
            db.flush()
            row = model(library_id=lib.id, path=f"/m/{name}/a.x", filename="a.x")
            db.add(row)
            db.flush()
            ids.append(row.id)
        db.commit()
    response = lib_env.client.post(url, json={"file_ids": ids, **body})
    assert response.status_code == 200, response.text
    with lib_env.Session() as db:
        job = db.get(Job, response.json()["job_id"])
        assert json.loads(job.settings)["folders"] == ["/m/one", "/m/two"]


def test_route_renames_a_folder(lib_env, obs):
    root = lib_env.root / "m"
    with lib_env.Session() as db:
        folder, _, _ = _library(db, obs, root)
        url = f"/api/library-folders/{folder.id}/rename-folder"
    taken = lib_env.client.post(url, json={"path": "old", "name": "_quarantine"})
    assert (taken.status_code, taken.json()["code"]) == (400, "invalid")
    response = lib_env.client.post(url, json={"path": "old", "name": "new"})
    assert (response.status_code, response.json()) == (200, {"path": "new"})


def test_route_needs_a_session(anon_client):
    response = anon_client.post(
        "/api/library-folders/1/rename-folder", json={"path": "a", "name": "b"}
    )
    assert response.status_code == 401


@pytest.mark.parametrize(
    ("moving", "other"),
    [("old", "new"), ("old/s", "new"), ("old", "new/s")],
    ids=["equal", "inside", "containing"],
)
def test_a_rename_that_would_overlap_two_shows_is_409(db, obs, tmp_path, moving, other):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    db.add_all(
        [Show(name="a", folder=f"{root}/{moving}"), Show(name="b", folder=f"{root}/{other}")]
    )
    db.commit()
    _refused(db, folder, "old", "new", 409, "show_overlap")
    assert (root / "old" / "a.mp4").is_file()


@pytest.mark.parametrize("kind", ["file", "link"])
def test_a_name_taken_by_no_folder_is_name_taken(db, obs, tmp_path, kind):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    if kind == "file":
        (root / "new").write_bytes(b"x")
    else:
        (root / "new").symlink_to(tmp_path)
    _refused(db, folder, "old", "new", 409, "name_taken")


def test_an_underscore_name_is_refused_under_an_image_library(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    db.add(ImageLibrary(name="i", path=str(root), folder_id=folder.id))
    db.commit()
    _refused(db, folder, "old", "_new", 400, "invalid")


def test_an_underscore_name_is_fine_without_an_image_library(db, obs, tmp_path):
    folder, _, _ = _library(db, obs, tmp_path / "m")
    assert folder_ops.rename_folder(db, folder, "old", "_new") == "_new"


def test_a_finished_download_follows_the_rename(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    row = Download(
        url="u",
        status=DownloadStatus.COMPLETED,
        output_dir=f"{root}/old",
        output_path=f"{root}/old/a.mp4",
    )
    db.add(row)
    db.commit()
    folder_ops.rename_folder(db, folder, "old", "new")
    db.expire_all()
    assert (row.output_dir, row.output_path) == (f"{root}/new", f"{root}/new/a.mp4")


def _stub(obs, folder_id, rel):
    with obs() as session:
        session.add(ObsLibFavorite(folder_id=folder_id, rel_path=rel))
        session.commit()


def test_a_stub_does_not_pass_to_the_file_renamed_onto_it(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    with obs() as session:
        session.query(ObsLibFavorite).delete()
        session.commit()
    _stub(obs, folder.id, "new/a.mp4")
    _stub(obs, folder.id, "new/gone.mp4")
    folder_ops.rename_folder(db, folder, "old", "new")
    assert _stars(obs) == ["new/gone.mp4"]


def test_an_underscore_folder_of_images_can_be_renamed_to_another(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root, sub="_x")
    db.add(ImageLibrary(name="i", path=str(root), folder_id=folder.id))
    db.commit()
    assert folder_ops.rename_folder(db, folder, "_x", "_y") == "_y"


def test_a_download_of_an_earlier_file_cannot_delete_the_one_moved_there(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    row = Download(
        url="u",
        status=DownloadStatus.COMPLETED,
        output_dir=str(root),
        output_path=f"{root}/new/a.mp4",
    )
    db.add(row)
    db.commit()
    folder_ops.rename_folder(db, folder, "old", "new")
    db.expire_all()
    assert row.output_path is None
