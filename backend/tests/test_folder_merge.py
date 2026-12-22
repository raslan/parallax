import json
import os
import shutil
import unicodedata

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker

from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibAlias, ObsLibFavorite
from app.models.original import Backup
from app.models.settings import Setting
from app.services import folder_merge, folder_ops, fs_watcher
from app.services.common import clear_cancel, request_cancel, scan_active


@pytest.fixture
def obs(obs_db, monkeypatch):
    factory = sessionmaker(bind=obs_db.get_bind())
    monkeypatch.setattr(folder_ops, "ObsSession", factory)
    return factory


@pytest.fixture
def db(fs_db):
    with fs_db() as session:
        yield session


SOURCE = ("old/a.jpg", "old/x.jpg", "old/sub/b.jpg")
DEST = ("new/x.jpg",)


def _nfc(text):
    return unicodedata.normalize("NFC", text)


def _library(db, obs, root, names=SOURCE + DEST, starred=("old/x.jpg",)):
    """An image library over `root` holding `names`, each file's content its own first path."""
    folder = LibraryFolder(name="lib", path=str(root))
    db.add(folder)
    db.flush()
    lib = ImageLibrary(name="lib", path=str(root), folder_id=folder.id)
    db.add(lib)
    db.flush()
    for name in names:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(name)
        os.utime(path, (1_000_000_000, 1_000_000_000))
        db.add(
            ImageFile(
                library_id=lib.id,
                path=str(path),
                filename=path.name,
                extension=path.suffix,
                size=1,
            )
        )
    db.commit()
    with obs() as session:
        for name in starred:
            session.add(ObsLibFavorite(folder_id=folder.id, rel_path=name))
        session.commit()
    return folder, lib


def _rows(db, root):
    """{row id: path below the library}."""
    db.expire_all()
    return {
        i: os.path.relpath(p, root)
        for i, p in db.query(ImageFile.id, ImageFile.path).order_by(ImageFile.id)
    }


def _stars(obs):
    with obs() as session:
        return sorted(r for (r,) in session.query(ObsLibFavorite.rel_path))


def _tree(root):
    return sorted(
        os.path.relpath(os.path.join(path, name), root)
        for path, dirs, files in os.walk(root)
        for name in dirs + files
    )


def _journal(db):
    db.expire_all()
    return db.get(Setting, folder_ops.JOURNAL_KEY)


def _refused(db, folder, source, dest, status, code):
    with pytest.raises(folder_ops.FolderOpError) as caught:
        folder_ops.merge_folders(db, folder, source, dest)
    assert (caught.value.status, caught.value.code) == (status, code)
    return str(caught.value)


def test_merge_moves_everything_and_keeps_stars_and_records(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    before = _rows(db, root)
    plan = folder_ops.merge_folders(db, folder, "old", "new")
    assert not plan.copies
    moved = {
        "old/a.jpg": "new/a.jpg",
        "old/x.jpg": "new/x (1).jpg",
        "old/sub/b.jpg": "new/sub/b.jpg",
    }
    assert _rows(db, root) == {i: moved.get(p, p) for i, p in before.items()}
    assert (root / "new" / "x.jpg").read_text() == "new/x.jpg"
    assert (root / "new" / "x (1).jpg").read_text() == "old/x.jpg"
    assert _stars(obs) == ["new/x (1).jpg"]
    assert _journal(db) is None


def test_emptied_source_is_removed(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    (root / "old" / "empty").mkdir()
    # Both sides hide their tree; the source's own copy is left over after the merge.
    for side in ("old", "new"):
        (root / side / ".ignore").write_text("")
    monkeypatch.setattr(shutil, "rmtree", lambda *a, **k: pytest.fail("recursive delete"))
    folder_ops.merge_folders(db, folder, "old", "new")
    assert not (root / "old").exists()
    assert (root / "new" / "empty").is_dir()
    assert (root / "new" / ".ignore").is_file()


def test_folder_names_and_originals_records_follow(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root, names=("old/sub/b.jpg", "new/x.jpg"), starred=())
    kept = root / "old" / "_originals" / "image"
    kept.mkdir(parents=True)
    (kept / "gone.jpg").write_text("o")
    (kept / ".plexignore").write_text("*\n")
    db.add(
        Backup(
            kind="image",
            original_path=f"{root}/old/gone.jpg",
            backup_path=f"{kept}/gone.jpg",
            backup_size=1,
            state="done",
        )
    )
    db.commit()
    with obs() as session:
        session.add(ObsLibAlias(folder_id=folder.id, folder="old/sub", name="B"))
        session.commit()
    folder_ops.merge_folders(db, folder, "old", "new")
    db.expire_all()
    record = db.query(Backup).one()
    assert record.backup_path == f"{root}/new/_originals/image/gone.jpg"
    assert record.original_path == f"{root}/new/gone.jpg"
    with obs() as session:
        assert [a.folder for a in session.query(ObsLibAlias)] == ["new/sub"]


def test_a_library_added_through_a_symlink_follows(db, obs, tmp_path):
    root = tmp_path / "m"
    link = tmp_path / "link"
    root.mkdir()
    link.symlink_to(root)
    folder, _ = _library(db, obs, link)
    folder_ops.merge_folders(db, folder, "old", "new")
    assert sorted(_rows(db, link).values()) == [
        "new/a.jpg",
        "new/sub/b.jpg",
        "new/x (1).jpg",
        "new/x.jpg",
    ]


@pytest.mark.parametrize(
    ("source", "dest"), [("", "new"), ("old", "old"), ("old", "old/sub"), ("old", "_originals")]
)
def test_merge_into_itself_or_a_child_is_refused(db, obs, tmp_path, source, dest):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    (root / "_originals").mkdir()
    before = _tree(root)
    _refused(db, folder, source, dest, 400, "invalid")
    assert _tree(root) == before


def test_a_subfolder_with_the_same_name_is_refused(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root, names=("b/a/a/y.jpg",), starred=())
    message = _refused(db, folder, "b/a", "b", 400, "invalid")
    assert "same name" in message


def test_a_folder_that_cannot_be_planned_is_400_os_error(db, obs, tmp_path, monkeypatch):
    folder, _ = _library(db, obs, tmp_path / "m")

    def refuse(*_args):
        raise PermissionError(13, "Permission denied")

    monkeypatch.setattr(folder_ops, "plan_merge", refuse)
    assert _refused(db, folder, "old", "new", 400, "os_error") == "Permission denied"


@pytest.mark.parametrize("at", ["old", "new"])
def test_busy_on_either_folder_is_409(db, obs, tmp_path, at):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    settings = json.dumps({"video_paths": [f"{root}/{at}/v.mp4"]})
    db.add(Job(type=JobType.SUBTITLE_SYNC, status=JobStatus.PENDING, settings=settings))
    db.commit()
    _refused(db, folder, "old", "new", 409, "folder_busy")


@pytest.mark.parametrize("rel", ["old", "new", "old/sub"])
def test_a_queued_merge_keeps_its_folders_busy(db, obs, tmp_path, rel):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    _job(db, folder)
    with pytest.raises(folder_ops.FolderOpError) as caught:
        folder_ops.rename_folder(db, folder, rel, "other")
    assert caught.value.code == "folder_busy"


def test_two_libraries_that_would_become_one_are_refused(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root, names=("old/sub/a.jpg", "new/sub/b.jpg"), starred=())
    db.add_all(ImageLibrary(name=side, path=f"{root}/{side}/sub") for side in ("old", "new"))
    db.commit()
    before = _tree(root)
    _refused(db, folder, "old", "new", 409, "folder_exists")
    assert _tree(root) == before


def _third_fails(monkeypatch, name):
    real, calls = getattr(os, name), []

    def flaky(*args):
        calls.append(args)
        if len(calls) == 3:
            raise OSError(5, "Input/output error")
        return real(*args)

    monkeypatch.setattr(os, name, flaky)


def test_failed_move_moves_back_the_earlier_ones(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    tree, rows = _tree(root), _rows(db, root)
    _third_fails(monkeypatch, "rename")
    _refused(db, folder, "old", "new", 400, "os_error")
    assert _tree(root) == tree
    assert _rows(db, root) == rows
    assert _stars(obs) == ["old/x.jpg"]
    assert _journal(db) is None


def test_a_file_that_appears_at_the_target_is_never_overwritten(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    plan = folder_ops.plan_merge

    def then_someone_writes(src, dst):
        made = plan(src, dst)
        (root / "new" / "a.jpg").write_text("theirs")
        return made

    monkeypatch.setattr(folder_ops, "plan_merge", then_someone_writes)
    _refused(db, folder, "old", "new", 400, "os_error")
    assert (root / "new" / "a.jpg").read_text() == "theirs"
    assert (root / "old" / "a.jpg").read_text() == "old/a.jpg"


def test_database_failure_moves_everything_back(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    (root / "old" / ".ignore").write_text("")
    (root / "new" / ".ignore").write_text("")
    tree, rows = _tree(root), _rows(db, root)

    def fail(*_args, **_kwargs):
        raise OperationalError("x", {}, Exception("disk I/O error"))

    monkeypatch.setattr(folder_ops, "repath_observatory", fail)
    with pytest.raises(OperationalError):
        folder_ops.merge_folders(db, folder, "old", "new")
    assert _tree(root) == tree
    assert _rows(db, root) == rows
    assert _journal(db) is None


def test_a_move_that_cannot_be_undone_keeps_what_moved(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    real, calls = os.rename, []

    def one_way(src, dst):
        calls.append(src)
        if len(calls) > 1:
            raise OSError(16, "Device or resource busy")
        real(src, dst)

    monkeypatch.setattr(os, "rename", one_way)
    _refused(db, folder, "old", "new", 500, "merge_unfinished")
    assert sorted(_rows(db, root).values()) == [
        "new/a.jpg",
        "new/x.jpg",
        "old/sub/b.jpg",
        "old/x.jpg",
    ]
    assert _stars(obs) == ["old/x.jpg"]


def _job(db, folder, source="old", dest="new"):
    settings = json.dumps({"folder_id": folder.id, "source": source, "dest": dest})
    job = Job(type=JobType.FOLDER_MERGE, status=JobStatus.PENDING, settings=settings)
    db.add(job)
    db.commit()
    return job


def _run(db, job):
    folder_ops.run_merge_job(job.id)
    db.expire_all()
    return db.get(Job, job.id)


def test_copy_keeps_dates_and_removes_source_after(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, lib = _library(db, obs, root)
    seen = []
    real = shutil.copyfile

    def copy(src, dst):
        temp = os.path.basename(dst).startswith(".transcoding")
        seen.append((temp, scan_active("image", lib.id)))
        return real(src, dst)

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(shutil, "copyfile", copy)
        job = _run(db, _job(db, folder))
    assert (job.status, job.error) == (JobStatus.COMPLETED, None)
    assert (job.progress, job.processed_files, job.total_files) == (100.0, 3, 3)
    assert seen == [(True, True)] * 3
    assert (root / "new" / "x (1).jpg").stat().st_mtime == 1_000_000_000
    assert not (root / "old").exists()
    assert sorted(_rows(db, root).values()) == [
        "new/a.jpg",
        "new/sub/b.jpg",
        "new/x (1).jpg",
        "new/x.jpg",
    ]
    assert _stars(obs) == ["new/x (1).jpg"]
    assert _journal(db) is None
    assert not scan_active("image", lib.id)


def test_failed_copy_leaves_each_file_whole_on_one_side(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    names = ("old/a.jpg", "old/x.jpg", "new/x.jpg")
    folder, _ = _library(db, obs, root, names=names, starred=("old/a.jpg", "old/x.jpg"))
    real, calls = shutil.copyfile, []

    def flaky(src, dst):
        calls.append(src)
        if len(calls) == 2:
            with open(dst, "w") as fh:
                fh.write("hal")
            raise OSError(28, "No space left on device")
        return real(src, dst)

    monkeypatch.setattr(shutil, "copyfile", flaky)
    job = _run(db, _job(db, folder))
    assert job.status == JobStatus.FAILED
    assert "No space left" in job.error
    assert _tree(root) == ["new", "new/a.jpg", "new/x.jpg", "old", "old/x.jpg"]
    assert sorted(_rows(db, root).values()) == ["new/a.jpg", "new/x.jpg", "old/x.jpg"]
    assert _stars(obs) == ["new/a.jpg", "old/x.jpg"]
    assert _journal(db) is None


def test_a_copy_of_the_wrong_size_is_not_kept(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    tree = _tree(root)
    monkeypatch.setattr(shutil, "copyfile", lambda _src, dst: open(dst, "w").close())
    assert _run(db, _job(db, folder)).status == JobStatus.FAILED
    assert _tree(root) == tree


def test_cancel_stops_between_files(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    job = _job(db, folder)
    real = shutil.copyfile

    def cancel_then_copy(src, dst):
        request_cancel(job.id)
        return real(src, dst)

    monkeypatch.setattr(shutil, "copyfile", cancel_then_copy)
    try:
        ended = _run(db, job)
    finally:
        clear_cancel(job.id)
    assert (ended.status, ended.processed_files) == (JobStatus.CANCELLED, 1)
    assert (root / "new" / "a.jpg").is_file()
    assert (root / "old" / "x.jpg").is_file()
    assert (root / "old" / "sub" / "b.jpg").is_file()
    assert sorted(_rows(db, root).values()) == [
        "new/a.jpg",
        "new/x.jpg",
        "old/sub/b.jpg",
        "old/x.jpg",
    ]
    assert _journal(db) is None


def test_observatory_failure_in_a_job_keeps_the_copy_and_the_journal(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)

    def fail(*_args, **_kwargs):
        raise OperationalError("x", {}, Exception("locked"))

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(obs.class_, "commit", fail)
        job = _run(db, _job(db, folder, source="old/sub", dest="new"))
    assert job.status == JobStatus.FAILED
    assert (root / "new" / "b.jpg").is_file()
    assert not (root / "old" / "sub" / "b.jpg").exists()
    assert "new/b.jpg" in _rows(db, root).values()
    assert _journal(db) is not None
    folder_ops.recover(db)
    assert _journal(db) is None


def test_a_newer_observatory_keeps_every_move_in_the_journal(db, obs, tmp_path, monkeypatch):
    folder, _ = _library(db, obs, tmp_path / "m")
    monkeypatch.setattr(folder_ops.observatory_db, "newer_schema", True)
    assert _run(db, _job(db, folder)).status == JobStatus.COMPLETED
    assert len(json.loads(_journal(db).value)["files"]) == 3


def test_recover_leaves_a_running_job_alone(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    real, between = shutil.copyfile, []

    def sweep_then_copy(src, dst):
        folder_ops.retry_pending(db)
        between.append(_journal(db))
        return real(src, dst)

    monkeypatch.setattr(shutil, "copyfile", sweep_then_copy)
    assert _run(db, _job(db, folder)).status == JobStatus.COMPLETED
    assert between == [None] * 3


def test_preview_changes_nothing(lib_env, obs):
    root = lib_env.root / "m"
    with lib_env.Session() as db:
        folder, _ = _library(db, obs, root)
        url = f"/api/library-folders/{folder.id}/merge-preview"
    tree = _tree(root)
    response = lib_env.client.get(url, params={"source": "old", "dest": "new"})
    assert response.json() == {"files": 3, "renamed": 1, "copies": False}
    assert _tree(root) == tree
    with lib_env.Session() as db:
        assert db.query(Job).count() == 0
        assert db.get(Setting, folder_ops.JOURNAL_KEY) is None


def test_folders_route_leaves_out_hidden_excluded_and_links(lib_env, obs):
    root = lib_env.root / "m"
    with lib_env.Session() as db:
        folder, _ = _library(db, obs, root)
        url = f"/api/library-folders/{folder.id}/folders"
    (root / "old" / "_originals" / "image").mkdir(parents=True)
    (root / ".hidden").mkdir()
    (root / "link").symlink_to(root / "old")
    assert lib_env.client.get(url).json() == {"folders": ["new", "old", "old/sub"]}


def test_merge_route_moves_at_once(lib_env, obs):
    root = lib_env.root / "m"
    with lib_env.Session() as db:
        folder, _ = _library(db, obs, root)
        url = f"/api/library-folders/{folder.id}/merge-folder"
    response = lib_env.client.post(url, json={"source": "old", "dest": "new"})
    assert (response.status_code, response.json()) == (200, {"job_id": None})
    assert not (root / "old").exists()
    assert not lib_env.enqueued


def test_cross_mount_merge_queues_a_job(lib_env, obs, monkeypatch):
    root = lib_env.root / "m"
    with lib_env.Session() as db:
        folder, _ = _library(db, obs, root)
        url = f"/api/library-folders/{folder.id}/merge-folder"
        folder_id = folder.id
    monkeypatch.setattr(folder_merge, "_mount_points", lambda: ["/", str(root / "new")])
    tree = _tree(root)
    body = {"source": "old", "dest": "new"}
    job_id = lib_env.client.post(url, json=body).json()["job_id"]
    assert lib_env.enqueued == [(job_id, "run_merge_job", (job_id,))]
    assert _tree(root) == tree
    with lib_env.Session() as db:
        job = db.get(Job, job_id)
        assert (job.type, job.library_id) == (JobType.FOLDER_MERGE, None)
        assert json.loads(job.settings) == {"folder_id": folder_id, **body}
    again = lib_env.client.post(url, json=body)
    assert (again.status_code, again.json()["code"]) == (409, "folder_busy")


def test_removing_the_library_folder_cancels_its_merge(lib_env, obs, monkeypatch):
    monkeypatch.setattr(fs_watcher, "watch_library", lambda *a, **k: None)
    with lib_env.Session() as db:
        folder, _ = _library(db, obs, lib_env.root / "m")
        job_id = _job(db, folder).id
        url = f"/api/library-folders/{folder.id}"
    assert lib_env.client.delete(url).status_code == 204
    with lib_env.Session() as db:
        assert db.get(Job, job_id).status == JobStatus.CANCELLED


@pytest.mark.parametrize("path", ["folders", "merge-preview?source=a&dest=b"])
def test_get_routes_need_a_session(anon_client, path):
    assert anon_client.get(f"/api/library-folders/1/{path}").status_code == 401


def test_merge_route_needs_a_session(anon_client):
    response = anon_client.post(
        "/api/library-folders/1/merge-folder", json={"source": "a", "dest": "b"}
    )
    assert response.status_code == 401
