"""Moving a show to another base folder, and following one that was moved by hand."""

import asyncio
import json
import os
import shutil
import tempfile
import threading

import pytest

from app.models.download import Download, DownloadStatus
from app.models.job import Job, JobStatus
from app.models.library_folder import LibraryFolder
from app.models.original import Backup
from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import (
    artwork,
    folder_busy,
    show_files,
    show_folder_copy,
    show_folder_plan,
    show_health,
    show_listing,
    show_relocate,
    show_sync,
)
from app.services.show_listing import Entry

S = ShowVideoState


@pytest.fixture(autouse=True)
def sessions(fs_db, monkeypatch):
    monkeypatch.setattr(show_relocate, "SessionLocal", fs_db)
    monkeypatch.setattr(show_sync, "SessionLocal", fs_db)
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])
    monkeypatch.setattr(show_folder_plan, "_SPARE", 0)
    for state in (show_sync._active, show_sync._runs, show_relocate._progress):
        state.clear()
    show_health._running.clear()
    show_health._last_run.clear()
    return fs_db


@pytest.fixture
def db(sessions):
    with sessions() as session:
        yield session


@pytest.fixture
def other_drive():
    folder = tempfile.mkdtemp(dir="/dev/shm")
    yield folder
    shutil.rmtree(folder, ignore_errors=True)


@pytest.fixture(params=["same drive", "other drive"])
def base(request, tmp_path, other_drive):
    if request.param == "other drive":
        assert os.stat(other_drive).st_dev != os.stat(tmp_path).st_dev
        return other_drive
    (tmp_path / "new").mkdir()
    return str(tmp_path / "new")


@pytest.fixture
def show(db, tmp_path):
    """Two episodes with subtitles, a held one, and files of the user's own."""
    folder = tmp_path / "old" / "Alpha"
    folder.mkdir(parents=True)
    (tmp_path / "old" / "Another show").mkdir()
    s = Show(name="Alpha", folder=str(folder))
    s.sources.append(ShowSource(url="u", kind="playlist", title="P", season_number=1))
    db.add(s)
    db.flush()
    db.add(ShowSeason(show_id=s.id, season=1, key=f"source:{s.sources[0].id}"))
    for n, vid in enumerate("ab", 1):
        staged = tmp_path / f"Title {vid}.mp4"
        staged.write_bytes(vid.encode() * 1000)
        (tmp_path / f"Title {vid}.en.srt").write_text("sub")
        v = _video(db, s, vid, n)
        show_files.file_video(db, s, v, str(staged))
    pending = folder / ".pending" / "sync-h"
    pending.mkdir(parents=True)
    (pending / "h.mp4").write_bytes(b"held")
    _video(db, s, "h", 3, S.HELD, str(pending / "h.mp4"))
    (folder / "mine").mkdir()
    (folder / "mine" / "notes.txt").write_text("my notes")
    (folder / "empty").mkdir()
    os.symlink("notes.txt", folder / "mine" / "link.txt")
    db.commit()
    return s


def _video(db, show, vid, episode, state=S.FILED, path=None):
    v = ShowVideo(
        show_id=show.id,
        source_id=show.sources[0].id,
        video_id=vid,
        title=f"Title {vid}",
        season=1,
        episode=episode,
        state=state,
        path=path,
    )
    db.add(v)
    db.flush()
    return v


def tree(root):
    out = {}
    for here, dirs, files in os.walk(root):
        for name in files:
            path = os.path.join(here, name)
            rel = os.path.relpath(path, root)
            out[rel] = os.readlink(path) if os.path.islink(path) else open(path, "rb").read()
        for name in dirs:
            out[os.path.relpath(os.path.join(here, name), root) + "/"] = None
    return out


def wait():
    for t in threading.enumerate():
        if t.name == "show-move":
            t.join(20)


def move(db, show, base):
    plan = show_relocate.start_move(db, show, base)
    wait()
    db.expire_all()
    return plan, show_relocate.status(show.id)


def paths(db, show):
    return {v.video_id: v.path for v in db.query(ShowVideo).filter_by(show_id=show.id)}


def test_a_move_takes_everything_along(db, show, base):
    old = show.folder
    before = tree(old)
    db.add(
        Download(
            url="x", status="completed", output_dir=f"{old}/.pending", output_path=f"{old}/x.mp4"
        )
    )
    db.add(
        Backup(
            kind="video",
            backup_path=f"{old}/Season 01/_originals/video/a.mp4",
            original_path=f"{old}/Season 01/a.mp4",
            backup_size=1,
        )
    )
    db.commit()
    mtime = os.stat(f"{old}/mine/notes.txt").st_mtime_ns

    plan, status = move(db, show, base)
    new = f"{base}/Alpha"
    assert status["error"] is None and not status["active"] and status["left_files"] == 0
    assert (show.folder, show.pending_move) == (new, None)
    assert tree(new) == before
    assert not os.path.lexists(old) and os.listdir(base) == ["Alpha"]
    assert all(p.startswith(new + "/") and os.path.isfile(p) for p in paths(db, show).values())
    assert db.query(Download).one().output_path == f"{new}/x.mp4"
    assert db.query(Backup).one().backup_path == f"{new}/Season 01/_originals/video/a.mp4"
    assert db.query(Backup).one().original_path == f"{new}/Season 01/a.mp4"
    assert os.stat(f"{new}/mine/notes.txt").st_mtime_ns == mtime
    assert not show_health.locked(show.id)
    assert plan.untracked == ["mine/link.txt", "mine/notes.txt"]


def test_a_preview_counts_and_changes_nothing(db, show, base):
    before = tree(show.folder)
    plan = show_relocate.preview_move(db, show, base)
    assert plan.refusal is None and plan.new == f"{base}/Alpha"
    assert len(plan.tree.names) == len([v for v in before.values() if v is not None])
    assert plan.same_drive == base.endswith("new")
    assert tree(show.folder) == before and os.listdir(base) == []


@pytest.mark.parametrize("step", ["_record", "file", "check", "changed"])
def test_a_move_that_fails_changes_nothing(db, show, other_drive, monkeypatch, step):
    old, before, where = show.folder, tree(show.folder), paths(db, show)
    real = show_folder_copy._copy_file
    seen = []

    def copy(src, dest, tick):
        seen.append(src)
        if step == "file" and len(seen) == 3:
            raise OSError(28, "No space left on device")
        real(src, dest, tick)
        if step == "changed" and len(seen) == 3:
            (open(f"{old}/mine/late.txt", "w")).close()

    def broken(*a):
        raise RuntimeError("database is locked")

    monkeypatch.setattr(show_folder_copy, "_copy_file", copy)
    if step == "check":
        monkeypatch.setattr(show_folder_copy, "_digest", lambda *a: b"other")
    if step == "_record":
        monkeypatch.setattr(show_relocate, "_record", broken)
    _, status = move(db, show, other_drive)
    assert "back where it was" in status["error"]
    if step == "file":
        assert "No space left" in status["error"]
    if step == "changed":
        os.remove(f"{old}/mine/late.txt")
    assert (show.folder, show.pending_move) == (old, None)
    assert tree(old) == before and paths(db, show) == where
    assert os.listdir(other_drive) == []
    assert not show_health.locked(show.id)


def test_a_rename_that_cannot_be_recorded_is_undone(db, show, tmp_path, monkeypatch):
    old, before = show.folder, tree(show.folder)

    def broken(*a):
        raise RuntimeError("database is locked")

    monkeypatch.setattr(show_relocate, "_record", broken)
    (tmp_path / "new").mkdir()
    move(db, show, str(tmp_path / "new"))
    assert tree(old) == before and os.listdir(tmp_path / "new") == []
    assert (show.folder, show.pending_move) == (old, None)


def test_a_rename_refused_across_mounts_becomes_a_copy(db, show, tmp_path, monkeypatch):
    real = os.rename

    def rename(src, dest):
        if src == str(tmp_path / "old" / "Alpha"):
            raise OSError(18, "Invalid cross-device link")
        real(src, dest)

    monkeypatch.setattr(show_files.os, "rename", rename)
    before = tree(show.folder)
    (tmp_path / "new").mkdir()
    _, status = move(db, show, str(tmp_path / "new"))
    assert status["error"] is None and status["size_done"] == status["size"] > 0
    assert tree(tmp_path / "new" / "Alpha") == before and not (tmp_path / "old" / "Alpha").exists()


def test_a_file_changed_after_its_copy_is_not_removed(db, show, other_drive, monkeypatch):
    old = show.folder
    real = show_folder_copy.remove_copied

    def late(a, b, t):
        with open(f"{old}/mine/notes.txt", "w") as f:
            f.write("changed just now")
        with open(f"{old}/mine/added.txt", "w") as f:
            f.write("added just now")
        return real(a, b, t)

    monkeypatch.setattr(show_folder_copy, "remove_copied", late)
    _, status = move(db, show, other_drive)
    assert status["left"] == ["mine/added.txt", "mine/notes.txt"] and status["error"] is None
    assert sorted(v for v in tree(old).values() if v) == [b"added just now", b"changed just now"]
    assert show.folder == f"{other_drive}/Alpha"


def refusal(db, show, base):
    plan = show_relocate.preview_move(db, show, str(base))
    with pytest.raises(show_relocate.MoveError):
        show_relocate.start_move(db, show, str(base))
    return plan.refusal


def test_what_a_move_refuses(db, show, tmp_path, monkeypatch):
    new = tmp_path / "new"
    assert "no folder" in refusal(db, show, new)
    new.mkdir()
    assert "already in this folder" in refusal(db, show, tmp_path / "old")
    assert "inside" in refusal(db, show, tmp_path / "old" / "Alpha" / "mine")

    (new / "Alpha").mkdir()
    (new / "Alpha" / "theirs.txt").write_text("theirs")
    assert "already holds files" in refusal(db, show, new)
    assert (new / "Alpha" / "theirs.txt").read_text() == "theirs"
    shutil.rmtree(new / "Alpha")
    os.symlink(tmp_path, new / "Alpha")
    assert refusal(db, show, new)
    os.remove(new / "Alpha")

    db.add(Show(id=50, name="Beta", folder=str(new / "Alpha" / "Beta")))
    db.commit()
    assert "Another show" in refusal(db, show, new)
    db.query(Show).filter_by(id=50).delete()

    db.add(LibraryFolder(id=3, name="lib", path=show.folder))
    db.commit()
    assert "libraries" in refusal(db, show, new)
    db.query(LibraryFolder).delete()

    db.add(
        Job(type="organize", status=JobStatus.RUNNING, settings=json.dumps({"path": show.folder}))
    )
    db.commit()
    assert "working" in refusal(db, show, new)
    db.query(Job).delete()
    db.commit()

    link = os.path.join(show.folder, "mine", "abs")
    os.symlink(os.path.join(show.folder, "mine", "notes.txt"), link)
    assert "link" in refusal(db, show, new)
    os.remove(link)
    os.symlink("../../../new", link)
    assert "link" in refusal(db, show, new)
    os.remove(link)
    assert show_relocate.preview_move(db, show, str(new)).refusal is None


def test_a_move_needs_room_on_another_drive(db, show, other_drive, monkeypatch):
    monkeypatch.setattr(show_folder_plan, "_SPARE", 1 << 50)
    assert "free space" in refusal(db, show, other_drive)


def test_a_linked_show_folder_is_refused(db, show, tmp_path):
    (tmp_path / "new").mkdir()
    os.symlink(show.folder, tmp_path / "Link")
    show.folder = str(tmp_path / "Link")
    db.commit()
    assert "link" in refusal(db, show, tmp_path / "new")


def test_an_unplugged_show_is_not_moved(db, show, tmp_path):
    (tmp_path / "new").mkdir()
    shutil.rmtree(show.folder)
    assert "drive" in refusal(db, show, tmp_path / "new")


def test_a_show_with_no_files_yet_only_changes_its_folder(db, tmp_path):
    s = Show(name="Fresh", folder=str(tmp_path / "old" / "Fresh"))
    db.add(s)
    db.commit()
    (tmp_path / "new").mkdir()
    _, status = move(db, s, str(tmp_path / "new"))
    assert status["error"] is None and s.folder == str(tmp_path / "new" / "Fresh")


def test_a_sync_and_a_move_refuse_each_other(db, show, tmp_path):
    (tmp_path / "new").mkdir()
    assert show_sync.claim(show.id)
    assert "syncing" in refusal(db, show, tmp_path / "new")
    with pytest.raises(show_relocate.MoveError, match="syncing"):
        show_relocate.adopt(db, show, str(tmp_path / "new" / "Alpha"))
    show_sync._active.clear()
    with show_health.exclusive(show.id):
        assert not show_sync.claim(show.id)
        assert not show_sync.sync_active(show.id)
        assert "already running" in refusal(db, show, tmp_path / "new")


class Killed(BaseException):
    pass


def kill(monkeypatch, where, name, after=False):
    """The app stops at this step: nothing that follows runs, the undo included."""
    real = getattr(where, name)

    def dies(*a, **k):
        if after:
            real(*a, **k)
        raise Killed

    monkeypatch.setattr(where, name, dies)
    monkeypatch.setattr(show_relocate, "_put_back", lambda *a: (_ for _ in ()).throw(Killed()))


def run_until_killed(db, show, base):
    with pytest.raises(Killed):
        show_relocate._run(show.id, base, show_relocate.Progress("", ""))
    db.expire_all()
    assert show.pending_move


@pytest.mark.parametrize(
    ("where", "name", "after", "moved"),
    [
        (show_folder_copy, "_copy_file", True, False),
        (show_folder_copy, "scan", False, False),
        (show_relocate, "_record", False, False),
        (show_relocate, "_finish", False, True),
        (show_folder_copy, "_remove", True, True),
    ],
)
def test_a_restart_in_the_middle_of_a_copy(
    db, show, other_drive, monkeypatch, where, name, after, moved
):
    old, before = show.folder, tree(show.folder)
    with monkeypatch.context() as m:
        kill(m, where, name, after)
        run_until_killed(db, show, other_drive)
    show_relocate.recover()
    db.expire_all()
    here, gone = (f"{other_drive}/Alpha", old) if moved else (old, f"{other_drive}/Alpha")
    assert (show.folder, show.pending_move) == (here, None)
    assert tree(here) == before and not os.path.lexists(gone)
    assert [n for n in os.listdir(other_drive) if n != "Alpha"] == []
    assert all(os.path.isfile(p) for p in paths(db, show).values())
    told = show_relocate.status(show.id)["error"]
    assert (told is None) if moved else ("restarted" in told)


@pytest.mark.parametrize(
    ("name", "moved"), [("_move_disk", False), ("_record", False), ("_finish", True)]
)
def test_a_restart_in_the_middle_of_a_rename(db, show, tmp_path, monkeypatch, name, moved):
    (tmp_path / "new").mkdir()
    old, before = show.folder, tree(show.folder)
    with monkeypatch.context() as m:
        kill(m, show_relocate, name)
        run_until_killed(db, show, str(tmp_path / "new"))
    show_relocate.recover()
    db.expire_all()
    here = str(tmp_path / "new" / "Alpha") if moved else old
    assert (show.folder, show.pending_move) == (here, None)
    assert tree(here) == before
    assert all(os.path.isfile(p) for p in paths(db, show).values())


def test_an_unfinished_move_waits_for_its_drive(db, show, other_drive, monkeypatch):
    with monkeypatch.context() as m:
        kill(m, show_relocate, "_record")
        run_until_killed(db, show, other_drive)
    with monkeypatch.context() as m:
        m.setattr(show_health, "folder_usable", lambda folder: False)
        show_relocate.recover()
        db.expire_all()
        assert show.pending_move and os.listdir(other_drive)
    _, status = move(db, show, other_drive)
    assert status["error"] is None and show.folder == f"{other_drive}/Alpha"


def test_a_running_move_is_not_mistaken_for_an_unfinished_one(db, show, other_drive, monkeypatch):
    started, go_on = threading.Event(), threading.Event()
    real = show_folder_copy._copy_file

    def slow(*a):
        started.set()
        go_on.wait(10)
        real(*a)

    monkeypatch.setattr(show_folder_copy, "_copy_file", slow)
    show_relocate.start_move(db, show, other_drive)
    started.wait(10)
    db.refresh(show)
    assert show.pending_move
    with pytest.raises(show_relocate.MoveError, match="already running"):
        show_relocate.start_move(db, show, other_drive)
    with pytest.raises(show_relocate.MoveError, match="already running"):
        show_relocate.adopt(db, show, f"{other_drive}/Alpha")
    go_on.set()
    wait()
    db.expire_all()
    assert show_relocate.status(show.id)["error"] is None
    assert show.folder == f"{other_drive}/Alpha"


def adopt_by_hand(db, show, base, *, keep=False):
    """The user moves (or copies) the folder, then tells Parallax."""
    db.query(ShowVideo).filter_by(state=S.HELD).delete()
    db.commit()
    new = f"{base}/Alpha"
    (shutil.copytree if keep else shutil.move)(show.folder, new)
    return new


def test_files_already_there_are_found(db, show, base):
    old = show.folder
    db.add(Download(url="x", output_dir=old, output_path=f"{old}/x.mp4"))
    new = adopt_by_hand(db, show, base)
    before = tree(new)
    plan = show_relocate.adopt(db, show, show_folder_plan.adopt_target(show, base))
    assert (len(plan.paths), plan.missing) == (2, [])
    db.expire_all()
    assert show.folder == new and tree(new) == before
    assert all(p.startswith(new) and os.path.isfile(p) for p in paths(db, show).values())
    assert db.query(Download).one().output_path == f"{new}/x.mp4"
    assert {v.state for v in db.query(ShowVideo)} == {S.FILED}


def test_episodes_that_are_not_there_are_named_and_become_missing(db, show, base):
    old = show.folder
    new = adopt_by_hand(db, show, base, keep=True)
    os.remove(paths(db, show)["b"].replace(old, new))
    plan = show_relocate.preview_adopt(db, show, new)
    assert plan.missing == ["Title b"] and show.folder == old
    assert "mine/notes.txt" in plan.untracked and len(plan.left.names) > 2
    show_relocate.adopt(db, show, new)
    db.expire_all()
    got = {v.video_id: v for v in db.query(ShowVideo)}
    assert (got["a"].state, got["b"].state) == (S.FILED, S.MISSING)
    assert got["b"].path.startswith(new)
    assert os.path.isdir(old)


def test_paths_an_older_folder_change_left_behind_are_found_by_season(db, show, tmp_path):
    new = adopt_by_hand(db, show, str(tmp_path))
    show.folder = str(tmp_path / "somewhere")
    db.commit()
    plan = show_relocate.adopt(db, show, new)
    assert plan.missing == []
    assert all(os.path.isfile(p) for p in paths(db, show).values())


def test_a_folder_moved_by_hand_keeps_its_own_name(show, tmp_path):
    show.folder = "/gone/My own name"
    (tmp_path / "My own name").mkdir()
    assert show_folder_plan.adopt_target(show, str(tmp_path)) == str(tmp_path / "My own name")
    (tmp_path / "Alpha").mkdir()
    assert show_folder_plan.adopt_target(show, str(tmp_path)) == str(tmp_path / "Alpha")


def test_held_videos_block_only_the_change_without_a_move(db, show, tmp_path):
    (tmp_path / "new").mkdir()
    assert "held" in show_relocate.preview_adopt(db, show, str(tmp_path / "new" / "Alpha")).refusal
    assert show_relocate.preview_move(db, show, str(tmp_path / "new")).refusal is None


def _waiting(db, show):
    """A finished download that is not filed yet. Returns its path."""
    staged = f"{show.folder}/.pending/sync-h/w.mp4"
    with open(staged, "wb") as f:
        f.write(b"waiting")
    d = Download(url="w", output_dir=os.path.dirname(staged), output_path=staged, show_id=show.id)
    d.status = DownloadStatus.COMPLETED
    db.add(d)
    db.flush()
    _video(db, show, "w", 4, S.FAILED).download_id = d.id
    db.commit()
    return staged


def test_a_finished_download_waiting_to_be_filed_moves_along(db, show, base):
    _waiting(db, show)
    move(db, show, base)
    d = db.query(Download).one()
    assert d.output_path.startswith(base) and os.path.isfile(d.output_path)


def test_a_moved_show_syncs_in_its_new_place(db, show, base, monkeypatch):
    move(db, show, base)
    listed = [
        Entry(v, f"Title {v}", f"https://x.example/{v}", 1, 60.0, None, "Up", "videos")
        for v in ("a", "b", "h", "new")
    ]
    monkeypatch.setattr(show_listing, "list_entries", lambda url, *, shorts, live: listed)
    monkeypatch.setattr(show_sync.nfo, "probe_date_and_plot", lambda path: (None, None))
    fetched = []

    async def fake(download_id, max_concurrent=2):
        with show_sync.SessionLocal() as s:
            d = s.get(Download, download_id)
            fetched.append(d.title)
            d.output_path = os.path.join(d.output_dir, f"{d.title}.mp4")
            show_files._write(d.output_path, "clip")
            d.status = DownloadStatus.COMPLETED
            s.commit()

    monkeypatch.setattr(show_sync, "run_download", fake)
    asyncio.run(show_sync.run_sync(show.id))
    db.expire_all()
    assert fetched == ["Title new"]
    new = paths(db, show)["new"]
    assert new == f"{base}/Alpha/Season 01/Alpha - S01E04 - Title new.mp4" and os.path.isfile(new)


def test_a_base_folder_that_is_a_link_keeps_one_form_of_path(db, show, base, tmp_path):
    os.symlink(base, tmp_path / "link")
    _, status = move(db, show, str(tmp_path / "link"))
    assert status["error"] is None and show.folder == str(tmp_path / "link" / "Alpha")
    assert all(p.startswith(show.folder + "/") for p in paths(db, show).values())


def test_a_drive_that_goes_away_during_a_copy_is_cleaned_when_it_is_back(
    db, show, other_drive, tmp_path, monkeypatch
):
    old, before, mount = show.folder, tree(show.folder), tmp_path / "mount"
    os.symlink(other_drive, mount)

    def unplug(src, dest, tick):
        os.remove(mount)
        mount.mkdir()
        raise OSError(5, "Input/output error")

    with monkeypatch.context() as m:
        m.setattr(show_folder_copy, "_copy_file", unplug)
        _, status = move(db, show, str(mount))
    assert "could not be undone yet" in status["error"] and show.pending_move
    assert show.folder == old and tree(old) == before

    mount.rmdir()
    os.symlink(other_drive, mount)
    show_relocate.recover()
    db.expire_all()
    assert show.pending_move is None and os.listdir(other_drive) == []
    assert tree(old) == before


def test_a_last_rename_lost_in_a_power_cut_is_done_again(db, show, other_drive, monkeypatch):
    before, new = tree(show.folder), f"{other_drive}/Alpha"
    with monkeypatch.context() as m:
        kill(m, show_folder_copy, "_remove", after=True)
        run_until_killed(db, show, other_drive)
    os.rename(new, json.loads(show.pending_move)["temp"])
    show_relocate.recover()
    db.expire_all()
    assert (show.folder, show.pending_move) == (new, None)
    assert tree(new) == before and os.listdir(other_drive) == ["Alpha"]


def test_an_emptied_old_folder_does_not_lose_a_finished_download(db, show, base):
    staged = _waiting(db, show)
    db.query(ShowVideo).filter_by(state=S.HELD).delete()
    db.commit()
    old, new = show.folder, f"{base}/Alpha"
    shutil.move(old, new)
    os.mkdir(old)
    show_relocate.adopt(db, show, new)
    db.expire_all()
    assert db.query(Download).one().output_path == staged.replace(old, new)


def test_a_folder_a_show_is_being_copied_into_is_busy(db, show, other_drive, monkeypatch):
    seen = []
    real = show_folder_copy._copy_file

    def copy(*a):
        with show_relocate.SessionLocal() as s:
            seen.append(folder_busy.is_busy(s, [other_drive], Job.id < 0))
        real(*a)

    monkeypatch.setattr(show_folder_copy, "_copy_file", copy)
    move(db, show, other_drive)
    assert seen and all(seen)
    assert not folder_busy.is_busy(db, [other_drive], Job.id < 0)


@pytest.mark.parametrize("step", ["_copy_file", "_digest", "scan"])
def test_a_cancelled_copy_leaves_the_show_where_it_was(db, show, other_drive, monkeypatch, step):
    old, before, where = show.folder, tree(show.folder), paths(db, show)
    real, seen = getattr(show_folder_copy, step), []

    def cancel_on_the_way(*a):
        if len(seen) == (0 if step == "scan" else 2):
            show_relocate.cancel_move(show.id)
            assert show_relocate.status(show.id)["cancelling"]
        seen.append(a)
        return real(*a)

    monkeypatch.setattr(show_folder_copy, step, cancel_on_the_way)
    _, status = move(db, show, other_drive)
    assert status is None
    assert (show.folder, show.pending_move) == (old, None)
    assert tree(old) == before and paths(db, show) == where
    assert os.listdir(other_drive) == [] and not show_health.locked(show.id)
    if step != "scan":
        assert len(seen) == 3
    monkeypatch.undo()


def test_a_move_past_the_copy_can_no_longer_be_cancelled(db, show, other_drive, monkeypatch):
    real = show_relocate._record

    def late(*a):
        with pytest.raises(show_relocate.MoveError, match="finishing"):
            show_relocate.cancel_move(show.id)
        real(*a)

    monkeypatch.setattr(show_relocate, "_record", late)
    _, status = move(db, show, other_drive)
    assert status["error"] is None and show.folder == f"{other_drive}/Alpha"
    with pytest.raises(show_relocate.MoveError, match="No move"):
        show_relocate.cancel_move(show.id)
