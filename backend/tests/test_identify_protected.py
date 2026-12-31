"""Identify refuses to rename a folder it must never move, and moves nothing when it refuses."""

import os

import pytest

from app import config
from app.models.audio_library import AudioLibrary
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.original import Backup
from app.services import common, protected_folders
from app.services.common import now

ADVICE = "so choose the show's or movie's own folder instead."


@pytest.fixture
def env(lib_env, tmp_path, monkeypatch):
    media = tmp_path / "media"
    show = media / "shows" / "bad.name"
    show.mkdir(parents=True)
    (show / "ep1.mkv").write_bytes(b"x")
    monkeypatch.setattr(protected_folders, "mount_points", lambda: ["/", str(media)])
    lib_env.media, lib_env.show = media, show
    return lib_env


def _tree(root):
    return sorted(str(path) for path in root.rglob("*"))


def _preview(env, folder, **extra):
    video = str(env.show / "ep1.mkv")
    body = {
        "folder_path": str(folder),
        "type": "tv",
        "title": "Show",
        "year": 2020,
        "mappings": [{"file_path": video, "season_number": 1, "episode_number": 1}],
    }
    return env.client.post("/api/identify/preview", json=body | extra)


def _apply(env, folder):
    """What a page that never saw the refusal would send."""
    video = env.show / "ep1.mkv"
    return env.client.post(
        "/api/identify/apply",
        json={
            "file_ops": [{"old_path": str(video), "new_path": str(env.show / "renamed.mkv")}],
            "folder_ops": [{"old_path": str(folder), "new_path": str(env.root / "Show (2020)")}],
            "nfo_ops": [{"path": str(env.media / "tvshow.nfo"), "content": "x"}],
        },
    )


def _assert_refused(env, folder, reason):
    before = _tree(env.root)
    replies = [
        env.client.get("/api/identify/files", params={"path": str(folder)}),
        _preview(env, folder),
        _apply(env, folder),
    ]
    for reply in replies:
        assert reply.status_code == 400
        assert reply.json()["detail"].endswith(f"{reason}, {ADVICE}")
    assert _tree(env.root) == before


def _add_library(env, model, path, name="Shelf"):
    with env.Session() as db:
        db.add(model(name=name, path=str(path)))
        db.commit()


def test_a_mount_point_is_refused(env):
    _assert_refused(env, env.media, "is a mounted drive or folder")


def test_the_filesystem_root_is_refused(env):
    # Never applied for real: only the check runs, on the service.
    with pytest.raises(protected_folders.ProtectedFolder, match="top of the filesystem"):
        protected_folders.check_renamable(env.Session(), "/")
    assert _preview(env, "/").status_code == 400


def test_a_folder_that_contains_a_mount_point_is_refused(env, monkeypatch):
    mounts = ["/", str(env.media / "shows" / "bad.name" / "disk")]
    monkeypatch.setattr(protected_folders, "mount_points", lambda: mounts)
    _assert_refused(env, env.media / "shows", "has a mounted drive or folder inside it")


@pytest.mark.parametrize("spelling", ["{}/", "{}/shows/..", "{}/./"])
def test_another_spelling_of_a_mount_point_is_refused(env, spelling):
    _assert_refused(env, spelling.format(env.media), "is a mounted drive or folder")


def test_a_link_to_a_mount_point_is_refused(env):
    link = env.root / "alias"
    link.symlink_to(env.media)
    _assert_refused(env, link, "is a mounted drive or folder")


@pytest.mark.parametrize("picked", ["app", "app/data", "app/data/thumbs"])
def test_the_apps_own_folders_are_refused(env, monkeypatch, picked):
    (env.root / "app" / "data" / "thumbs").mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(protected_folders, "APP_FOLDERS", (str(env.root / "app" / "data"),))
    _assert_refused(env, env.root / picked, "holds Parallax's own files")


def test_the_apps_folders_are_its_data_scratch_and_code():
    code = os.path.dirname(os.path.dirname(protected_folders.__file__))
    assert {config.DATA_DIR, config.SCRATCH_DIR, code} < set(protected_folders.APP_FOLDERS)
    assert os.path.isfile(os.path.join(code, "main.py"))


@pytest.mark.parametrize("model", [Library, ImageLibrary, AudioLibrary])
def test_a_folder_that_contains_a_library_is_refused(env, model):
    _add_library(env, model, env.show)
    _assert_refused(env, env.media / "shows", "contains the library “Shelf”")


@pytest.mark.parametrize(
    ("model", "kind"), [(Library, "video"), (ImageLibrary, "image"), (AudioLibrary, "audio")]
)
def test_a_librarys_own_folder_is_refused(env, model, kind):
    _add_library(env, model, env.show)
    _assert_refused(env, env.show, f"is the {kind} library “Shelf”")


def test_a_folder_smuggled_in_as_a_file_is_refused(env):
    before = _tree(env.root)
    move = {"old_path": str(env.media), "new_path": str(env.root / "gone")}
    reply = env.client.post("/api/identify/apply", json={"file_ops": [move], "folder_ops": []})
    assert reply.status_code == 400
    assert _tree(env.root) == before


def _renamed(env, folder, **extra):
    plan = _preview(env, folder, **extra)
    assert plan.status_code == 200
    ops = {key: plan.json()[key] for key in ("file_ops", "folder_ops")}
    reply = env.client.post("/api/identify/apply", json=ops)
    assert reply.status_code == 200
    return reply.json()


def _rename(env, folder, **extra):
    assert _renamed(env, folder, **extra)["failures"] == []


def test_an_ordinary_show_folder_is_renamed(env):
    _add_library(env, Library, env.media / "shows")
    params = {"path": str(env.show)}
    assert env.client.get("/api/identify/files", params=params).status_code == 200
    _rename(env, env.show)
    new = env.media / "shows" / "Show (2020)" / "Season 01"
    assert os.listdir(new) == ["Show (2020) - S01E01 - Episode 1.mkv"]


def test_a_folder_named_like_the_start_of_a_mount_or_library_is_renamed(env, monkeypatch):
    monkeypatch.setattr(protected_folders, "mount_points", lambda: ["/", f"{env.show}-disk"])
    _add_library(env, AudioLibrary, f"{env.show} two")
    _rename(env, env.show)


def test_a_mount_point_is_allowed_as_the_move_to_folder(env):
    _rename(env, env.show, target_dir=str(env.media))
    assert (env.media / "Show (2020)" / "Season 01").is_dir()
    assert not env.show.exists()


def test_mount_points_are_read_and_decoded(tmp_path):
    table = tmp_path / "mountinfo"
    table.write_text(
        "22 1 8:1 / / rw - ext4 /dev/sda1 rw\n"
        "23 22 8:1 /m /media/my\\040disk\\134x rw shared:1 - ext4 /dev/sda1 rw\n"
    )
    assert common.mount_points(str(table)) == ["/", "/media/my disk\\x"]
    assert "/" in common.mount_points()


def test_backups_follow_a_renamed_show_folder(env):
    _add_library(env, Library, env.media / "shows")
    kept = env.media / "shows" / "_originals" / "video" / "ep1.mkv"
    with env.Session() as db:
        original = str(env.show / "ep9.mkv")
        db.add(Backup(kind="video", original_path=original, backup_path=str(kept), backup_size=1))
        db.commit()

    _rename(env, env.show)

    with env.Session() as db:
        backup = db.query(Backup).one()
        assert backup.original_path == str(env.show.parent / "Show (2020)" / "ep9.mkv")
        assert backup.backup_path == str(kept)


def test_a_name_a_removed_library_still_holds_is_refused_and_nothing_moves(env):
    _add_library(env, Library, env.media / "shows")
    taken = env.show.parent / "Show (2020)"
    with env.Session() as db:
        db.add(LibraryFolder(name="Old", path=str(taken), removed_at=now()))
        db.commit()

    reply = _renamed(env, env.show)

    assert "a library you removed" in reply["failures"][0]["error"]
    assert env.show.is_dir() and not taken.exists()
