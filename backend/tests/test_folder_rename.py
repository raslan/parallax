import json
import os
import unicodedata

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker

from app.models.download import Download, DownloadStatus
from app.models.file import File
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibFavorite
from app.models.settings import Setting
from app.models.show import Show
from app.services import folder_ops, show_sync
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


def test_an_unfinished_change_is_never_overwritten(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _, _ = _library(db, obs, root)
    (root / "other").mkdir()
    pending = PathMap(dirs={f"{root}/gone": f"{root}/old"})
    folder_ops.write_journal(db, pending)
    monkeypatch.setattr(folder_ops, "repath_observatory", _fails)
    _refused(db, folder, "other", "new", 409, "folder_busy")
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


@pytest.mark.parametrize(
    "error", [OperationalError("x", {}, Exception("locked")), PermissionError(13, "denied")]
)
def test_recover_logs_and_carries_on(db, obs, tmp_path, monkeypatch, caplog, error):
    root = tmp_path / "m"
    _library(db, obs, root)
    folder_ops.write_journal(db, PathMap(dirs={f"{root}/old": f"{root}/new"}))
    os.rename(root / "old", root / "new")

    def fail(*_args):
        raise error

    monkeypatch.setattr(folder_ops, "repath_observatory", fail)
    folder_ops.recover(db)
    assert "folder change" in caplog.text
    assert _paths(db) == [f"{root}/old/a.mp4"]
    assert _journal(db) is not None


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
