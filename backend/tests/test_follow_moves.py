"""Stars (and folder names) follow the files Parallax itself renames."""

import os
import subprocess
from types import SimpleNamespace

import pytest
from sqlalchemy.orm import sessionmaker

from app.models.library_folder import LibraryFolder
from app.models.show import Show, ShowSeason, ShowSource, ShowVideo
from app.services import (
    artwork,
    compressor,
    image_replace,
    observatory_repath,
    renamer,
    show_move,
    show_renumber,
    show_sync,
    toolbox,
)
from app.services import observatory_data as data
from tests.test_show_move import seed


@pytest.fixture
def stars(fs_db, obs_db, tmp_path, monkeypatch):
    root = tmp_path / "lib"
    root.mkdir()
    with fs_db() as db:
        db.add(LibraryFolder(id=7, name="lib", path=str(root)))
        db.commit()
    monkeypatch.setattr(observatory_repath, "SessionLocal", fs_db)
    monkeypatch.setattr(observatory_repath, "ObsSession", sessionmaker(bind=obs_db.get_bind()))

    def star(path):
        data.set_favorite(obs_db, 7, os.path.relpath(path, root), True)

    def starred():
        obs_db.expire_all()
        return {rel for rel, _ in data.favorites(obs_db, 7)}

    def names():
        obs_db.expire_all()
        return data.aliases(obs_db, 7)

    return SimpleNamespace(root=root, db=fs_db, obs=obs_db, star=star, starred=starred, names=names)


def _video(path):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=64x64:d=1:r=10", str(path)],
        check=True,
    )


def test_video_compress_extension_change_keeps_star(stars):
    src = stars.root / "a.avi"
    _video(src)
    stars.star(src)

    ok, err, final, _ = compressor._compress_one(
        str(src), "h264", 28, "fast", job_id=1, keep_original=False
    )

    assert (ok, err, final) == (True, None, str(stars.root / "a.mkv"))
    assert stars.starred() == {"a.mkv"}


def test_toolbox_container_change_keeps_star(stars):
    src = stars.root / "a.webm"
    _video(src)
    stars.star(src)

    ok, err, final, _ = toolbox._toolbox_fix_one(
        str(src), {"rotate_deg": 90}, job_id=1, keep_original=False
    )

    assert (ok, err, final) == (True, None, str(stars.root / "a.mkv"))
    assert stars.starred() == {"a.mkv"}


def test_image_format_change_keeps_star(stars, monkeypatch):
    monkeypatch.setattr(image_replace, "SessionLocal", stars.db)
    src, tmp = stars.root / "a.heic", stars.root / ".compressing-x.jpg"
    src.write_bytes(b"original")
    tmp.write_bytes(b"new")
    stars.star(src)

    image_replace.replace_original(
        1, str(src), str(tmp), lambda _: str(stars.root / "a.jpg"), keep_original=False
    )

    assert stars.starred() == {"a.jpg"}


def _apply_identify(stars, file_ops, folder_ops):
    ops = [
        [{"old_path": str(a), "new_path": str(b)} for a, b in group]
        for group in (file_ops, folder_ops)
    ]
    with stars.db() as db:
        return renamer.apply_ops(ops[0], ops[1], db)


def test_identify_file_rename_keeps_star(stars):
    old, new = stars.root / "a.mkv", stars.root / "Season 01" / "A - S01E01.mkv"
    old.write_bytes(b"x")
    stars.star(old)

    _, failures = _apply_identify(stars, [(old, new)], [])

    assert failures == []
    assert stars.starred() == {"Season 01/A - S01E01.mkv"}


def test_identify_folder_rename_keeps_stars_and_names(stars):
    old, new = stars.root / "show.s01", stars.root / "Show"
    old.mkdir()
    (old / "a.mkv").write_bytes(b"x")
    stars.star(old / "a.mkv")
    data.set_alias(stars.obs, 7, "show.s01", "Mine")

    _, failures = _apply_identify(stars, [(old / "a.mkv", old / "b.mkv")], [(f"{old}/", new)])

    assert failures == []
    assert stars.starred() == {"Show/b.mkv"}
    assert stars.names() == {"Show": "Mine"}


def test_observatory_error_does_not_fail_the_rename(stars, monkeypatch):
    def broken(*_):
        raise RuntimeError("boom")

    monkeypatch.setattr(observatory_repath, "repath_observatory", broken)
    old, new = stars.root / "a.mkv", stars.root / "b.mkv"
    old.write_bytes(b"x")

    successes, failures = _apply_identify(stars, [(old, new)], [])

    assert (successes, failures) == ([str(old)], [])
    assert new.exists()


@pytest.fixture
def show(stars, monkeypatch):
    """A show with one filed, starred video in season 1."""
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])
    show_sync._active.clear()
    folder = stars.root / "Alpha"
    folder.mkdir()
    with stars.db() as db:
        row = Show(name="Alpha", folder=str(folder))
        row.sources.append(ShowSource(url="u", kind="playlist", title="P", season_number=1))
        db.add(row)
        db.commit()
        video = seed(db, row, stars.root.parent, 1, 1)
        stars.star(video.path)
        show_id, video_id = row.id, video.id
    return SimpleNamespace(id=show_id, video=video_id)


def _rel_path(stars, db, video_id):
    return os.path.relpath(db.get(ShowVideo, video_id).path, stars.root)


def test_show_move_keeps_star(stars, show):
    with stars.db() as db:
        show_move.move_videos(db, db.get(Show, show.id), [show.video], None)
        moved = _rel_path(stars, db, show.video)

    assert moved.startswith("Alpha/Season 02/")
    assert stars.starred() == {moved}


def test_show_renumber_keeps_star(stars, show):
    with stars.db() as db:
        row = db.get(Show, show.id)
        source = row.sources[0]
        db.query(ShowSeason).filter_by(show_id=show.id).update({"key": f"source:{source.id}"})
        db.commit()
        show_renumber.renumber(db, row, source, 4)
        moved = _rel_path(stars, db, show.video)

    assert moved.startswith("Alpha/Season 04/")
    assert stars.starred() == {moved}


def test_failed_show_move_leaves_star(stars, show, monkeypatch):
    before = stars.starred()

    def fail():
        raise OSError("disk full")

    with stars.db() as db:
        monkeypatch.setattr(db, "commit", fail)
        with pytest.raises(OSError, match="disk full"):
            show_move.move_videos(db, db.get(Show, show.id), [show.video], None)

    assert stars.starred() == before
