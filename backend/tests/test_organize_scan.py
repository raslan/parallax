import os
import threading
import time

import pytest

from app.services import organize_files, organize_scan
from app.services.organize_scan import Counts

RealThread = threading.Thread


@pytest.fixture(autouse=True)
def _reset():
    organize_scan.invalidate()
    yield
    organize_scan.invalidate()


def scan(root):
    organize_scan.start_scan(str(root))
    for _ in range(200):
        if organize_scan.scan_state()["status"] != "running":
            break
        time.sleep(0.05)
    assert organize_scan.scan_state()["status"] == "done"


def make_tree(tmp_path):
    (tmp_path / "a.jpg").write_bytes(b"x" * 10)
    (tmp_path / "n.txt").write_bytes(b"x" * 5)
    sub = tmp_path / "sub"
    (sub / "deep").mkdir(parents=True)
    (sub / "v.mp4").write_bytes(b"x" * 100)
    (sub / "deep" / "s.mp3").write_bytes(b"x" * 1000)
    (sub / "deep" / "b.jpg").write_bytes(b"x" * 1)
    return tmp_path


def test_scan_counts_subtree_totals(tmp_path):
    root = str(make_tree(tmp_path).resolve())
    scan(root)
    node = organize_scan.get_node(root)
    assert node.direct == Counts(files=2, images=1, other=1, bytes=15)
    assert node.total == Counts(files=5, images=2, videos=1, audio=1, other=1, bytes=1116)
    sub = organize_scan.get_node(os.path.join(root, "sub"))
    assert sub.direct == Counts(files=1, videos=1, bytes=100)
    assert sub.total == Counts(files=3, images=1, videos=1, audio=1, bytes=1101)
    assert organize_scan.scan_state()["folders_scanned"] == 3
    assert organize_scan.get_node(os.path.join(root, "nope")) is None


def test_scan_skips_hidden_and_symlinks(tmp_path):
    (tmp_path / "ok.jpg").write_bytes(b"x")
    (tmp_path / ".hid.jpg").write_bytes(b"x")
    (tmp_path / ".hdir").mkdir()
    (tmp_path / ".hdir" / "z.jpg").write_bytes(b"x")
    outside = tmp_path.parent / (tmp_path.name + "-out")
    outside.mkdir()
    (outside / "o.jpg").write_bytes(b"x")
    (tmp_path / "link").symlink_to(outside)
    (tmp_path / "flink.jpg").symlink_to(outside / "o.jpg")
    scan(tmp_path.resolve())
    node = organize_scan.get_node(str(tmp_path.resolve()))
    assert node.total == Counts(files=1, images=1, bytes=1)
    assert node.children == {}


def test_scan_unicode_and_long_names(tmp_path):
    d = tmp_path / "한국어 폴더"
    d.mkdir()
    long_name = "a" * 196 + ".jpg"
    (d / long_name).write_bytes(b"xy")
    (d / "노래.mp3").write_bytes(b"x")
    scan(tmp_path.resolve())
    node = organize_scan.get_node(str((tmp_path / "한국어 폴더").resolve()))
    assert node.name == "한국어 폴더"
    assert node.direct == Counts(files=2, images=1, audio=1, bytes=3)


def test_apply_deleted_files_updates_ancestors(tmp_path):
    root = str(make_tree(tmp_path).resolve())
    scan(root)
    deep = os.path.join(root, "sub", "deep")
    organize_scan.apply_deleted_files(deep, Counts(files=1, audio=1, bytes=1000))
    assert organize_scan.get_node(deep).direct == Counts(files=1, images=1, bytes=1)
    assert organize_scan.get_node(deep).total == Counts(files=1, images=1, bytes=1)
    assert organize_scan.get_node(os.path.join(root, "sub")).total.files == 2
    assert organize_scan.get_node(root).total == Counts(
        files=4, images=2, videos=1, other=1, bytes=116
    )


def test_remove_folder_updates_ancestors(tmp_path):
    root = str(make_tree(tmp_path).resolve())
    scan(root)
    organize_scan.remove_folder(os.path.join(root, "sub", "deep"))
    assert organize_scan.get_node(os.path.join(root, "sub", "deep")) is None
    assert organize_scan.get_node(os.path.join(root, "sub")).total == Counts(
        files=1, videos=1, bytes=100
    )
    assert organize_scan.get_node(root).total == Counts(
        files=3, images=1, videos=1, other=1, bytes=115
    )
    organize_scan.remove_folder(root)
    assert organize_scan.get_node(root) is not None


def test_apply_deleted_files_unknown_path_is_noop(tmp_path):
    root = str(make_tree(tmp_path).resolve())
    scan(root)
    before = organize_scan.get_node(root).total
    snap = Counts(**vars(before))
    organize_scan.apply_deleted_files(os.path.join(root, "nope"), Counts(files=1, bytes=5))
    organize_scan.apply_deleted_files("/elsewhere", Counts(files=1, bytes=5))
    assert organize_scan.get_node(root).total == snap


def test_apply_deleted_files_clamps_at_zero(tmp_path):
    root = str(make_tree(tmp_path).resolve())
    scan(root)
    deep = os.path.join(root, "sub", "deep")
    organize_scan.apply_deleted_files(deep, Counts(files=9, audio=9, images=9, bytes=99999))
    node = organize_scan.get_node(deep)
    assert node.direct == Counts() and node.total == Counts()
    for p in (root, os.path.join(root, "sub")):
        t = organize_scan.get_node(p).total
        assert min(vars(t).values()) >= 0


def test_remove_folder_clamps_and_unknown_noop(tmp_path):
    root = str(make_tree(tmp_path).resolve())
    scan(root)
    sub = organize_scan.get_node(os.path.join(root, "sub"))
    organize_scan.get_node(root).total.files = 0
    organize_scan.get_node(root).total.bytes = 0
    organize_scan.remove_folder(os.path.join(root, "nope"))
    assert "sub" in organize_scan.get_node(root).children
    organize_scan.remove_folder(sub.path)
    t = organize_scan.get_node(root).total
    assert min(vars(t).values()) >= 0


def test_snapshot_copies_node(tmp_path):
    root = str(make_tree(tmp_path).resolve())
    scan(root)
    snap = organize_scan.snapshot(root)
    assert snap["name"] == os.path.basename(root)
    assert [c["name"] for c in snap["children"]] == ["sub"]
    assert snap["total"]["files"] == 5
    organize_scan.remove_folder(os.path.join(root, "sub"))
    assert [c["name"] for c in snap["children"]] == ["sub"]
    assert organize_scan.snapshot(os.path.join(root, "sub")) is None


def test_folder_view_breadcrumbs_parent_and_sorted_subfolders(tmp_path):
    root_p = make_tree(tmp_path)
    for n in ("B", "a", "한글"):
        (root_p / "sub" / n).mkdir()
    root = str(root_p.resolve())
    scan(root)

    top = organize_scan.folder_view(root, root)
    assert top["parent"] is None
    assert top["breadcrumbs"] == [{"name": os.path.basename(root), "path": root}]
    assert top["total"]["files"] == 5 and top["direct"]["files"] == 2

    sub = os.path.join(root, "sub")
    view = organize_scan.folder_view(root, sub)
    assert view["path"] == sub and view["name"] == "sub" and view["parent"] == root
    assert [s["name"] for s in view["subfolders"]] == ["a", "B", "deep", "한글"]

    deep = organize_scan.folder_view(root, os.path.join(sub, "deep"))
    assert deep["breadcrumbs"] == [
        {"name": os.path.basename(root), "path": root},
        {"name": "sub", "path": sub},
        {"name": "deep", "path": os.path.join(sub, "deep")},
    ]
    assert organize_scan.folder_view(root, os.path.join(root, "nope")) is None


def test_invalidate_clears(tmp_path):
    root = str(make_tree(tmp_path).resolve())
    scan(root)
    organize_scan.invalidate()
    assert organize_scan.get_node(root) is None
    assert organize_scan.scan_state() == {
        "status": "idle",
        "folders_scanned": 0,
        "root": None,
        "refreshing": False,
    }


def test_start_scan_idempotent_while_running(tmp_path, monkeypatch):
    organize_scan.organize_tree._state["status"] = "running"
    started = []
    monkeypatch.setattr(organize_scan.threading, "Thread", lambda **kw: started.append(kw))
    organize_scan.start_scan(str(tmp_path))
    assert started == []


@pytest.fixture
def threads(monkeypatch):
    captured: list[tuple] = []

    class FakeThread:
        def __init__(self, target, args, daemon=None):
            captured.append((target, args))

        def start(self):
            pass

    monkeypatch.setattr(organize_scan.threading, "Thread", FakeThread)
    return captured


@pytest.fixture
def on_scandir(monkeypatch):
    hooks: dict[str, list] = {}
    calls: list[str] = []
    real = organize_scan.os.scandir

    def fake(path):
        calls.append(str(path))
        for fn in hooks.pop(str(path), []):
            fn()
        return real(path)

    monkeypatch.setattr(organize_scan.os, "scandir", fake)

    def add(path, fn):
        hooks.setdefault(str(path), []).append(fn)

    add.calls = calls
    return add


def _run(captured):
    target, args = captured
    target(*args)


def test_stale_scan_cannot_report_progress_or_swap_result(tmp_path, threads, on_scandir):
    root = str(make_tree(tmp_path).resolve())
    organize_scan.start_scan(root)
    organize_scan.invalidate()
    other = tmp_path / "sub"
    organize_scan.start_scan(str(other))
    _run(threads[0])
    assert on_scandir.calls == []
    state = organize_scan.scan_state()
    assert state == {
        "status": "running",
        "folders_scanned": 0,
        "root": str(other),
        "refreshing": False,
    }
    assert organize_scan.get_node(root) is None
    _run(threads[1])
    assert organize_scan.scan_state()["status"] == "done"
    assert organize_scan.get_node(str(other)).total.files == 3


def test_scan_invalidated_mid_walk_stops_early(tmp_path, threads, on_scandir):
    root = str(make_tree(tmp_path).resolve())
    sub = os.path.join(root, "sub")
    organize_scan.start_scan(root)

    def supersede():
        organize_scan.invalidate()
        organize_scan.start_scan(sub)

    on_scandir(sub, supersede)
    _run(threads[0])
    assert os.path.join(sub, "deep") not in on_scandir.calls
    assert organize_scan.scan_state() == {
        "status": "running",
        "folders_scanned": 0,
        "root": sub,
        "refreshing": False,
    }
    assert organize_scan.get_node(root) is None


def test_file_delete_during_scan_is_not_lost(tmp_path, threads, on_scandir):
    root = str(make_tree(tmp_path).resolve())
    organize_scan.start_scan(root)
    deep = os.path.join(root, "sub", "deep")

    def delete_counted_file():
        os.remove(os.path.join(root, "a.jpg"))
        organize_scan.apply_deleted_files(root, organize_scan.file_counts("a.jpg", 10))

    on_scandir(deep, delete_counted_file)
    _run(threads[0])
    assert organize_scan.scan_state()["status"] == "done"
    assert organize_scan.get_node(root).direct == Counts(files=1, other=1, bytes=5)
    assert organize_scan.get_node(root).total.files == 4
    assert on_scandir.calls.count(root) == 2


def test_folder_delete_during_scan_is_not_lost(tmp_path, threads, on_scandir):
    import shutil

    root = str(make_tree(tmp_path).resolve())
    sub = os.path.join(root, "sub")
    deep = os.path.join(sub, "deep")
    organize_scan.start_scan(root)

    def delete_walked_folder():
        shutil.rmtree(deep)
        organize_scan.remove_folder(deep)

    on_scandir(deep, delete_walked_folder)
    _run(threads[0])
    assert organize_scan.scan_state()["status"] == "done"
    assert organize_scan.get_node(deep) is None
    assert organize_scan.get_node(sub).total == Counts(files=1, videos=1, bytes=100)
    assert organize_scan.scan_state()["folders_scanned"] == 2


def test_dirty_rescans_are_bounded(tmp_path, threads, on_scandir):
    root = str(make_tree(tmp_path).resolve())
    organize_scan.start_scan(root)
    hits = []

    def keep_deleting():
        hits.append(1)
        organize_scan.apply_deleted_files(root, Counts())
        on_scandir(root, keep_deleting)

    on_scandir(root, keep_deleting)
    _run(threads[0])
    assert organize_scan.scan_state()["status"] == "done"
    assert len(hits) == organize_scan._MAX_PASSES
    assert organize_scan.get_node(root) is not None


@pytest.fixture
def scanned(tmp_path, threads):
    """A finished scan of ``make_tree``; ``threads`` is empty again."""
    root = str(make_tree(tmp_path).resolve())
    organize_scan.start_scan(root)
    _run(threads.pop())
    assert organize_scan.scan_state()["status"] == "done"
    return root


def test_unforced_scan_walks_again_and_serves_the_old_tree_meanwhile(scanned, threads):
    os.mkdir(os.path.join(scanned, "new"))
    organize_scan.start_scan(scanned)
    state = organize_scan.scan_state()
    assert state["status"] == "running" and state["refreshing"]
    assert set(organize_scan.get_node(scanned).children) == {"sub"}
    _run(threads[0])
    state = organize_scan.scan_state()
    assert state["status"] == "done" and not state["refreshing"]
    assert set(organize_scan.get_node(scanned).children) == {"sub", "new"}


def test_only_an_unforced_scan_of_the_same_root_is_a_refresh(scanned, threads):
    organize_scan.start_scan(scanned, force=True)
    assert not organize_scan.scan_state()["refreshing"]
    _run(threads[0])
    organize_scan.start_scan(os.path.join(scanned, "sub"))
    assert not organize_scan.scan_state()["refreshing"]


def test_a_failed_refresh_is_an_error(scanned, threads, monkeypatch):
    organize_scan.start_scan(scanned)
    monkeypatch.setattr(organize_scan.organize_tree, "_build", lambda *a: 1 / 0)
    _run(threads[0])
    state = organize_scan.scan_state()
    assert state["status"] == "error" and not state["refreshing"]


def test_opening_again_during_a_refresh_adds_one_walk_not_a_scan(scanned, threads, on_scandir):
    organize_scan.start_scan(scanned)

    def add_to_a_walked_folder_and_open_again():
        with open(os.path.join(scanned, "late.jpg"), "wb") as fh:
            fh.write(b"x")
        organize_scan.start_scan(scanned)
        organize_scan.start_scan(scanned)

    on_scandir(os.path.join(scanned, "sub", "deep"), add_to_a_walked_folder_and_open_again)
    _run(threads[0])
    assert len(threads) == 1
    assert on_scandir.calls.count(scanned) == 2
    assert organize_scan.get_node(scanned).direct.images == 2


def test_changes_during_a_refresh_show_at_once_and_stay(scanned, threads, on_scandir):
    sub = os.path.join(scanned, "sub")
    organize_scan.start_scan(scanned)
    seen = []

    def rename_walked_folder():
        organize_files.rename_folder(scanned, os.path.join(sub, "deep"), "renamed")
        seen.append(set(organize_scan.get_node(sub).children))

    on_scandir(os.path.join(sub, "deep"), rename_walked_folder)
    _run(threads[0])
    assert seen == [{"renamed"}]
    assert set(organize_scan.get_node(sub).children) == {"renamed"}
    assert organize_scan.get_node(sub).total.files == 3


def test_a_walk_ending_inside_a_delete_is_not_swapped_in(scanned, threads, on_scandir, monkeypatch):
    deep = os.path.join(scanned, "sub", "deep")
    with open(os.path.join(deep, "kept.txt"), "wb") as fh:
        fh.write(b"x")
    organize_scan.start_scan(scanned)
    first_gone = threading.Event()
    real_delete = organize_files._delete_one

    def slow_delete(root, path):
        if first_gone.is_set():
            deadline = time.monotonic() + 0.3
            while organize_scan.scan_state()["status"] == "running":
                if time.monotonic() > deadline:
                    break
                time.sleep(0.01)
        done = real_delete(root, path)
        first_gone.set()
        return done

    monkeypatch.setattr(organize_files, "_delete_one", slow_delete)
    paths = [os.path.join(deep, n) for n in ("s.mp3", "b.jpg")]
    deleting = RealThread(target=organize_files.delete_files, args=(scanned, paths))

    def delete_begins():
        deleting.start()
        assert first_gone.wait(5)

    on_scandir(deep, delete_begins)
    _run(threads[0])
    deleting.join(5)
    assert organize_scan.scan_state()["status"] == "done"
    assert organize_scan.get_node(deep).direct == Counts(files=1, other=1, bytes=1)


def test_a_stuck_change_does_not_hold_up_a_new_root(tmp_path):
    root = make_tree(tmp_path).resolve()
    with organize_scan.changing():
        organize_scan.invalidate()
        scan(root / "sub")


def test_folder_paths_lists_the_whole_tree_without_the_root(tmp_path):
    assert organize_scan.organize_tree.folder_paths() is None
    root = str(make_tree(tmp_path).resolve())
    scan(root)
    assert organize_scan.organize_tree.folder_paths() == [f"{root}/sub", f"{root}/sub/deep"]
