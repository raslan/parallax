import json
import os
import shutil
import unicodedata

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker

from app.models.audio_library import AudioLibrary
from app.models.download import Download
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobLog, JobStatus, JobType
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibAlias, ObsLibFavorite
from app.models.original import Backup
from app.models.settings import Setting
from app.models.show import Show
from app.services import (
    audio_scanner,
    folder_journal,
    folder_merge,
    folder_merge_job,
    folder_ops,
    fs_watcher,
    image_scanner,
    scanner,
)
from app.services.common import clear_cancel, request_cancel, scan_active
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
    folder_merge_job.run_merge_job(job.id)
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


def _scan(db, kind, root):
    """Run a scan of a new or existing `kind` library over `root`; returns its job."""
    model, job_type, run = {
        "video": (Library, JobType.SCAN, None),
        "image": (ImageLibrary, JobType.IMAGE_SCAN, image_scanner.scan_image_library),
        "audio": (AudioLibrary, JobType.AUDIO_SCAN, audio_scanner.scan_audio_library),
    }[kind]
    lib = db.query(model).filter(model.path == str(root)).first()
    if lib is None:
        lib = model(name=kind, path=str(root))
        db.add(lib)
        db.commit()
    if run is None:
        scanner.scan_library(lib.id)
    else:
        job = Job(type=job_type, status=JobStatus.PENDING, library_id=lib.id)
        db.add(job)
        db.commit()
        run(lib.id, job.id)
    db.expire_all()
    return db.query(Job).filter(Job.type == job_type).order_by(Job.id.desc()).first()


@pytest.mark.parametrize("status", [JobStatus.PENDING, JobStatus.RUNNING])
@pytest.mark.parametrize("kind", ["video", "image", "audio"])
def test_a_scan_refuses_while_a_merge_is_queued_or_running(db, obs, tmp_path, kind, status):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    before = _rows(db, root)
    _job(db, folder).status = status
    db.commit()
    scan = _scan(db, kind, root)
    assert scan.status == JobStatus.FAILED
    assert "merge" in scan.error
    assert _rows(db, root) == before


def test_a_merge_elsewhere_does_not_hold_scans(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    _job(db, folder)
    other = tmp_path / "other"
    other.mkdir()
    assert folder_journal.scan_refusal(db, str(other)) is None


def test_a_scan_started_mid_merge_keeps_the_rows(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    ids = set(_rows(db, root))
    real, scans = shutil.copyfile, []

    def scan_then_copy(src, dst):
        if scans == [] and (root / "new" / "a.jpg").exists():
            scans.append(_scan(db, "image", root).status)
        return real(src, dst)

    monkeypatch.setattr(shutil, "copyfile", scan_then_copy)
    assert _run(db, _job(db, folder)).status == JobStatus.COMPLETED
    assert scans == [JobStatus.FAILED]
    assert set(_rows(db, root)) == ids


def test_a_merge_does_not_start_beside_a_running_scan(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, lib = _library(db, obs, root)
    tree = _tree(root)
    db.add(Job(type=JobType.IMAGE_SCAN, status=JobStatus.RUNNING, library_id=lib.id))
    db.commit()
    job = _run(db, _job(db, folder))
    assert job.status == JobStatus.FAILED
    assert _tree(root) == tree


def test_copies_reach_the_disk_before_any_source_goes(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    events = []
    real = {name: getattr(os, name) for name in ("fsync", "rename", "remove")}

    def fsync(fd):
        events.append(("fsync", os.readlink(f"/proc/self/fd/{fd}")))
        real["fsync"](fd)

    def rename(src, dst):
        events.append(("rename", str(src)))
        real["rename"](src, dst)

    def remove(path):
        events.append(("remove", str(path)))
        real["remove"](path)

    for name, fake in (("fsync", fsync), ("rename", rename), ("remove", remove)):
        monkeypatch.setattr(os, name, fake)
    assert _run(db, _job(db, folder)).status == JobStatus.COMPLETED
    temps = [path for kind, path in events if kind == "rename"]
    assert len(temps) == 3
    for temp in temps:
        assert events.index(("fsync", temp)) < events.index(("rename", temp))
    first = next(
        i for i, (kind, p) in enumerate(events) if kind == "remove" and f"{root}/old/" in p
    )
    synced = {path for kind, path in events[:first] if kind == "fsync"}
    assert {f"{root}/new", f"{root}/new/sub"} <= synced


VIDEO = ("old/a.jpg", "old/v.en.srt", "old/v.mp4", "old/v.nfo")
MERGED = ["new/v (1).en.srt", "new/v (1).mp4", "new/v (1).nfo"]


def _videos(db, obs, root, *more):
    folder, _ = _library(db, obs, root, names=(*VIDEO, *more, "new/v.mp4"), starred=())
    return folder


def _files(root, side):
    return sorted(p.relative_to(root).as_posix() for p in (root / side).iterdir())


def test_cancel_waits_for_the_end_of_a_group(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    job = _job(db, _videos(db, obs, root, "old/z.jpg"))
    real = shutil.copyfile

    def cancel_in_the_group(src, dst):
        if os.path.basename(src).startswith("v."):
            request_cancel(job.id)
        return real(src, dst)

    monkeypatch.setattr(shutil, "copyfile", cancel_in_the_group)
    try:
        ended = _run(db, job)
    finally:
        clear_cancel(job.id)
    assert ended.status == JobStatus.CANCELLED
    assert _files(root, "old") == ["old/z.jpg"]
    assert set(MERGED) <= set(_files(root, "new"))
    # A second run finds nothing of the group to tear apart.
    assert _run(db, _job(db, db.query(LibraryFolder).one())).status == JobStatus.COMPLETED
    assert set(_files(root, "new")) == {*MERGED, "new/v.mp4", "new/a.jpg", "new/z.jpg"}


def test_a_group_that_fails_part_way_stays_in_the_source(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder = _videos(db, obs, root)
    real, calls = shutil.copyfile, []

    def third_fails(src, dst):
        calls.append(src)
        if len(calls) == 3:
            raise OSError(28, "No space left on device")
        return real(src, dst)

    monkeypatch.setattr(shutil, "copyfile", third_fails)
    assert _run(db, _job(db, folder)).status == JobStatus.FAILED
    assert _files(root, "old") == ["old/v.en.srt", "old/v.mp4", "old/v.nfo"]
    assert _files(root, "new") == ["new/a.jpg", "new/v.mp4"]
    assert "new/a.jpg" in _rows(db, root).values()
    assert "old/v.mp4" in _rows(db, root).values()


def test_sources_that_hold_a_group_together_go_last(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder = _videos(db, obs, root)
    real, removed = os.remove, []

    def remove(path):
        if f"{root}/old/v." in str(path):
            removed.append(os.path.basename(path))
        real(path)

    monkeypatch.setattr(os, "remove", remove)
    _run(db, _job(db, folder))
    assert removed[-1] == "v.mp4"
    assert len(removed) == 3


def _during_copy_of(monkeypatch, name, act):
    """Run `act` once the source called `name` has been copied; returns the copy order."""
    real, order = shutil.copyfile, []

    def copy(src, dst):
        order.append(os.path.basename(src))
        real(src, dst)
        if order[-1] == name:
            act()

    monkeypatch.setattr(shutil, "copyfile", copy)
    return order


def _log(db, job):
    return " ".join(m for (m,) in db.query(JobLog.message).filter(JobLog.job_id == job.id))


@pytest.mark.parametrize("changed", ["v.mp4", "v.en.srt"])
@pytest.mark.parametrize("how", ["size", "mtime"])
def test_a_source_that_changed_while_copied_is_kept(db, obs, tmp_path, monkeypatch, changed, how):
    root = tmp_path / "m"
    folder = _videos(db, obs, root)
    path = root / "old" / changed

    def change():
        if how == "size":
            path.write_text("something longer than before")
            os.utime(path, (1_000_000_000, 1_000_000_000))
        else:
            os.utime(path, (2_000_000_000, 2_000_000_000))

    _during_copy_of(monkeypatch, "v.nfo", change)  # the group's last file
    job = _run(db, _job(db, folder))
    assert job.status == JobStatus.COMPLETED
    # The whole group stays, so no sidecar is left without its media.
    assert _files(root, "old") == ["old/v.en.srt", "old/v.mp4", "old/v.nfo"]
    assert set(MERGED) <= set(_files(root, "new"))
    assert f"Kept {changed}" in _log(db, job)


def test_a_source_already_gone_does_not_stop_the_others(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder = _videos(db, obs, root)
    _during_copy_of(monkeypatch, "v.nfo", (root / "old" / "v.en.srt").unlink)
    job = _run(db, _job(db, folder))
    assert (job.status, job.error) == (JobStatus.COMPLETED, None)
    assert not (root / "old").exists()


def test_the_media_of_a_group_is_copied_first(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder = _videos(db, obs, root)
    order = _during_copy_of(monkeypatch, "", None)
    _run(db, _job(db, folder))
    assert [name for name in order if name.startswith("v.")][0] == "v.mp4"


@pytest.mark.parametrize(("size", "commits"), [(200, 1), (2, 2)])
def test_records_are_written_once_per_batch(db, obs, tmp_path, monkeypatch, size, commits):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    monkeypatch.setattr(folder_merge_job, "BATCH_FILES", size)
    real, seen = folder_ops.commit_moves, []

    def commit(session, moves, **kwargs):
        # Every original a batch covers is still there when its records are written.
        seen.append([os.path.exists(old) for old in moves.files])
        return real(session, moves, **kwargs)

    monkeypatch.setattr(folder_ops, "commit_moves", commit)
    assert _run(db, _job(db, folder)).status == JobStatus.COMPLETED
    # The last call moves what names the emptied folders.
    assert len(seen) == commits + 1
    assert all(all(present) for present in seen[:-1])


def test_a_batch_that_cannot_be_recorded_takes_its_copies_back(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    tree, rows = _tree(root), _rows(db, root)

    def fail(*_args, **_kwargs):
        raise OperationalError("x", {}, Exception("disk I/O error"))

    monkeypatch.setattr(folder_ops, "repath_observatory", fail)
    assert _run(db, _job(db, folder)).status == JobStatus.FAILED
    # The copies are gone; an empty destination folder made for them may stay.
    assert [p for p in _tree(root) if p != "new/sub"] == tree
    assert _rows(db, root) == rows
    assert _journal(db) is None


def test_an_empty_destination_with_records_is_refused(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    (root / "new" / "x.jpg").unlink()  # as a nested drive that is not connected looks
    message = _refused(db, folder, "old", "new", 400, "invalid")
    assert "empty" in message
    assert (root / "old" / "a.jpg").is_file()


def test_recovery_removes_the_temp_copies_of_a_dead_job(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    dead, alive = _job(db, folder), _job(db, folder)
    for job, status in ((dead, JobStatus.CANCELLED), (alive, JobStatus.RUNNING)):
        job.status = status
        job.settings = json.dumps(json.loads(job.settings) | {"copying": True})
    db.commit()
    (root / "new" / "sub").mkdir()
    left = root / "new" / "sub" / f".transcoding-merge-{dead.id}"
    kept = root / "new" / f".transcoding-merge-{alive.id}"
    left.write_text("half")
    kept.write_text("half")
    folder_ops.recover(db)
    assert not left.exists()
    assert kept.exists()
    db.expire_all()
    assert "copying" not in json.loads(dead.settings)


def test_recovery_lists_each_directory_once(db, obs, tmp_path, monkeypatch):
    root = tmp_path / "m"
    names = [f"old/{n}.jpg" for n in range(30)]
    _library(db, obs, root, names=(*names, "new/x.jpg"), starred=())
    moves = {f"{root}/{n}": f"{root}/new/{os.path.basename(n)}" for n in names}
    folder_ops.write_journal(db, PathMap(files=moves))
    for old, new in moves.items():
        os.rename(old, new)
    real, listed = os.listdir, []

    def listdir(path="."):
        listed.append(str(path))
        return real(path)

    monkeypatch.setattr(os, "listdir", listdir)
    folder_ops.recover(db)
    assert _journal(db) is None
    assert listed.count(f"{root}/old") <= 1
    assert listed.count(f"{root}/new") <= 1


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


def test_a_name_that_is_not_text_does_not_stop_merging(lib_env, obs):
    root = lib_env.root / "m"
    with lib_env.Session() as db:
        folder, _ = _library(db, obs, root)
        url = f"/api/library-folders/{folder.id}"
    odd = os.fsencode(root / "old") + b"/caf\xe9"
    os.makedirs(odd + b"/inner")
    with open(odd + b"/inner/n\xe9.txt", "w") as f:
        f.write("kept")
    assert lib_env.client.get(f"{url}/folders").json() == {"folders": ["new", "old", "old/sub"]}
    body = {"source": "old", "dest": "new"}
    assert lib_env.client.get(f"{url}/merge-preview", params=body).status_code == 200
    assert lib_env.client.post(f"{url}/merge-folder", json=body).status_code == 200
    with open(os.fsencode(root / "new") + b"/caf\xe9/inner/n\xe9.txt") as f:
        assert f.read() == "kept"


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
    monkeypatch.setattr(folder_merge, "mount_points", lambda: ["/", str(root / "new")])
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


@pytest.mark.parametrize(
    ("moving", "other"),
    [("old", "new"), ("old/sub", "new"), ("old", "new/s")],
    ids=["equal", "inside", "containing"],
)
def test_a_merge_that_would_overlap_two_shows_is_409(db, obs, tmp_path, moving, other):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    db.add_all(
        [Show(name="a", folder=f"{root}/{moving}"), Show(name="b", folder=f"{root}/{other}")]
    )
    db.commit()
    before = _tree(root)
    _refused(db, folder, "old", "new", 409, "show_overlap")
    assert _tree(root) == before


def test_a_merge_into_an_underscore_folder_of_images_is_refused(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root, names=("old/a.jpg", "_p/in/b.jpg"), starred=())
    _refused(db, folder, "old", "_p/in", 400, "invalid")


def _fail_the_second_commit(monkeypatch):
    real, calls = folder_ops.commit_moves, []

    def commit(*args, **kwargs):
        calls.append(1)
        if len(calls) == 2:
            raise OperationalError("x", {}, Exception("disk I/O error"))
        return real(*args, **kwargs)

    monkeypatch.setattr(folder_ops, "commit_moves", commit)


def test_recovery_keeps_a_star_the_batches_already_moved(db, obs, tmp_path, monkeypatch):
    folder, _ = _library(db, obs, tmp_path / "m")
    monkeypatch.setattr(folder_merge, "mount_points", lambda: [str(tmp_path / "m" / "new")])
    _fail_the_second_commit(monkeypatch)
    assert _run(db, _job(db, folder)).status == JobStatus.FAILED
    folder_ops.recover(db)
    assert _journal(db) is None
    assert _stars(obs) == ["new/x (1).jpg"]


def test_a_copy_merge_keeps_the_download_it_moved(db, obs, tmp_path):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root)
    moved, stale = (
        Download(url="u", status="completed", output_dir=str(root), output_path=f"{root}/{rel}")
        for rel in ("old/x.jpg", "new/a.jpg")
    )
    db.add_all([moved, stale])
    db.commit()
    assert _run(db, _job(db, folder)).status == JobStatus.COMPLETED
    db.expire_all()
    assert (moved.output_path, stale.output_path) == (f"{root}/new/x (1).jpg", None)


@pytest.mark.parametrize(("source", "dest"), [("_p/a", "_p/b"), ("_p", "_q")])
def test_merging_what_image_scans_already_skip_is_fine(db, obs, tmp_path, source, dest):
    root = tmp_path / "m"
    folder, _ = _library(db, obs, root, names=(f"{source}/a.jpg", f"{dest}/b.jpg"), starred=())
    folder_ops.merge_folders(db, folder, source, dest)
    assert (root / dest / "a.jpg").is_file()
