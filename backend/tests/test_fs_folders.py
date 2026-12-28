import json
import os
from types import SimpleNamespace

from app.services import folder_walk
from app.services.folder_walk import walk_folders


def _lines(res):
    return [json.loads(x) for x in res.text.splitlines()]


def _stream(client, path, **params):
    got = _lines(client.get("/api/fs/folders", params={"path": str(path), **params}))
    assert got[-1] == {"done": True}
    return [p for batch in got[:-1] for p in batch]


def _walk(top, scanned_only=False):
    return [p for batch in walk_folders(str(top), scanned_only) for p in batch]


def test_streams_every_folder_shallow_first(client, tmp_path):
    (tmp_path / "a" / "deep" / "er").mkdir(parents=True)
    (tmp_path / "b").mkdir()
    (tmp_path / "file.txt").write_text("x")
    assert _stream(client, tmp_path) == ["a", "b", "a/deep", "a/deep/er"]


def test_lists_a_linked_folder_without_entering_it(tmp_path):
    (tmp_path / "real" / "inner").mkdir(parents=True)
    (tmp_path / "link").symlink_to(tmp_path / "real")
    (tmp_path / "loop").symlink_to(tmp_path)
    assert _walk(tmp_path) == ["link", "loop", "real", "real/inner"]


def test_leaves_out_hidden_folders(tmp_path):
    (tmp_path / ".hidden" / "x").mkdir(parents=True)
    (tmp_path / "seen").mkdir()
    assert _walk(tmp_path) == ["seen"]


def test_scanned_only_leaves_out_folders_a_scan_skips(client, tmp_path):
    (tmp_path / "Shows").mkdir()
    (tmp_path / "_originals" / "x").mkdir(parents=True)
    assert _stream(client, tmp_path) == ["Shows", "_originals", "_originals/x"]
    assert _stream(client, tmp_path, scanned_only=True) == ["Shows"]


def test_an_unreadable_folder_does_not_end_the_walk(tmp_path, monkeypatch):
    (tmp_path / "a" / "below").mkdir(parents=True)
    (tmp_path / "b" / "below").mkdir(parents=True)
    real = os.scandir

    def scandir(path):
        if path == str(tmp_path / "a"):
            raise PermissionError(path)
        return real(path)

    monkeypatch.setattr(folder_walk.os, "scandir", scandir)
    assert _walk(tmp_path) == ["a", "b", "b/below"]


def test_virtual_folders_are_not_entered(monkeypatch):
    names = {"/": ["dev", "media", "proc", "run", "sys"], "/media": ["proc"], "/media/proc": []}

    class Entries(list):
        def __enter__(self):
            return self

        def __exit__(self, *_):
            return None

    def scandir(path):
        return Entries(
            SimpleNamespace(
                name=n, is_dir=lambda follow_symlinks=True: True, is_symlink=lambda: False
            )
            for n in names[path]
        )

    monkeypatch.setattr(folder_walk.os, "scandir", scandir)
    assert _walk("/") == ["media", "media/proc"]


def test_a_quiet_walk_still_yields(tmp_path, monkeypatch):
    for name in ("a", "b", "c"):
        (tmp_path / name).mkdir()
    ticks = iter(range(1000))
    monkeypatch.setattr(folder_walk, "monotonic", lambda: next(ticks))
    batches = list(walk_folders(str(tmp_path), False))
    assert batches[0] == ["a", "b", "c"]
    assert len(batches) > 2
    assert not any(batches[1:])


def test_missing_folder_is_404(client, tmp_path):
    res = client.get("/api/fs/folders", params={"path": str(tmp_path / "gone")})
    assert res.status_code == 404


def test_a_broken_link_does_not_hide_its_siblings(client, tmp_path):
    for name in ("a", "b", "z"):
        (tmp_path / name).mkdir()
    (tmp_path / "m").symlink_to(tmp_path / "m")
    assert _stream(client, tmp_path) == ["a", "b", "z"]
    got = client.get("/api/fs/browse", params={"path": str(tmp_path)})
    assert got.json()["dirs"] == ["a", "b", "z"]


def test_leaves_out_names_that_are_not_text(tmp_path):
    os.mkdir(os.fsencode(tmp_path) + b"/caf\xe9")
    (tmp_path / "plain").mkdir()
    assert _walk(tmp_path) == ["plain"]
