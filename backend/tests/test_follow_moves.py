"""Stars (and folder names) follow the files Parallax itself renames."""

import os
import subprocess
from types import SimpleNamespace

import pytest
from sqlalchemy import event
from sqlalchemy.orm import sessionmaker

from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibPeaks
from app.models.show import Show, ShowSeason, ShowSource, ShowVideo
from app.services import (
    artwork,
    audio_compressor,
    compressor,
    image_replace,
    observatory_repath,
    renamer,
    show_move,
    show_relocate,
    show_renumber,
    show_reorder,
    show_sync,
    toolbox,
)
from app.services import observatory_data as data
from app.services.path_map import PathMap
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


@pytest.mark.media
def test_video_compress_extension_change_keeps_star(stars):
    src = stars.root / "a.avi"
    _video(src)
    stars.star(src)

    ok, err, final, _ = compressor._compress_one(
        str(src), "h264", 28, "fast", job_id=1, keep_original=False
    )

    assert (ok, err, final) == (True, None, str(stars.root / "a.mkv"))
    assert stars.starred() == {"a.mkv"}


@pytest.mark.media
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


@pytest.mark.media
def test_audio_compress_keeps_star(stars, monkeypatch):
    monkeypatch.setattr(audio_compressor, "SessionLocal", stars.db)
    src = stars.root / "a.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=d=1", str(src)], check=True)
    stars.star(src)

    ok, err = audio_compressor._compress_one(
        str(src), "libopus", ".opus", 96, job_id=1, keep_original=False
    )

    assert (ok, err) == (True, None)
    assert stars.starred() == {"a.opus"}


def test_reorder_exchanging_names_carries_the_star(stars, show):
    with stars.db() as db:
        row = db.get(Show, show.id)
        first = db.get(ShowVideo, show.video)
        second = seed(db, row, stars.root.parent, 1, 2)
        for v in (first, second):
            v.title = "Same"
        db.commit()
        show_reorder.reorder(db, row, [show_reorder.SeasonLayout(1, [second.id, first.id])], [])
        names = [first.path, second.path]
        show_reorder.reorder(db, row, [show_reorder.SeasonLayout(1, [first.id, second.id])], [])
        # The two now hold each other's names.
        assert [second.path, first.path] == names
        starred_now = _rel_path(stars, db, show.video)
        show_reorder.reorder(db, row, [show_reorder.SeasonLayout(1, [second.id, first.id])], [])
        moved = _rel_path(stars, db, show.video)

    assert moved != starred_now
    assert stars.starred() == {moved}


@pytest.fixture
def other(stars):
    """A second library folder beside the first."""
    root = stars.root.parent / "other"
    root.mkdir()
    with stars.db() as db:
        db.add(LibraryFolder(id=8, name="other", path=str(root)))
        db.commit()

    def starred():
        stars.obs.expire_all()
        return {rel for rel, _ in data.favorites(stars.obs, 8)}

    return SimpleNamespace(root=root, starred=starred)


def test_a_file_moved_to_another_library_takes_its_star(stars, other):
    old, new = stars.root / "a.mkv", other.root / "in" / "a.mkv"
    old.write_bytes(b"x")
    stars.star(old)
    at = data.favorites(stars.obs, 7)[0][1]

    _apply_identify(stars, [(old, new)], [])

    assert stars.starred() == set()
    assert data.favorites(stars.obs, 8) == [("in/a.mkv", at)]


def test_a_folder_moved_to_another_library_takes_stars_names_and_covers(stars, other):
    old, new = stars.root / "show", other.root / "Show"
    old.mkdir()
    (old / "a.mkv").write_bytes(b"x")
    stars.star(old / "a.mkv")
    data.set_alias(stars.obs, 7, "show", "Mine")
    data.set_cover(stars.obs, 7, "show", "show/a.mkv", "#112233")
    stars.obs.add(ObsLibPeaks(folder_id=7, rel_path="show/a.mkv", buckets=b"wave"))
    stars.obs.commit()

    _apply_identify(stars, [], [(old, new)])

    assert (stars.starred(), stars.names(), data.covers(stars.obs, 7)) == (set(), {}, {})
    assert other.starred() == {"Show/a.mkv"}
    assert data.aliases(stars.obs, 8) == {"Show": "Mine"}
    assert data.covers(stars.obs, 8) == {"Show": ("Show/a.mkv", "#112233")}
    assert stars.obs.get(ObsLibPeaks, (8, "Show/a.mkv")).buckets == b"wave"


def test_a_stale_star_at_the_destination_library_is_merged(stars, other):
    old, new = stars.root / "a.mkv", other.root / "a.mkv"
    old.write_bytes(b"x")
    stars.star(old)
    data.set_favorite(stars.obs, 8, "a.mkv", True)
    at = data.favorites(stars.obs, 7)[0][1]

    _apply_identify(stars, [(old, new)], [])

    assert stars.starred() == set()
    assert data.favorites(stars.obs, 8) == [("a.mkv", at)]


def test_a_file_moved_out_of_every_library_keeps_its_stub(stars, other):
    old, new = stars.root / "a.mkv", stars.root.parent / "nowhere" / "a.mkv"
    old.write_bytes(b"x")
    stars.star(old)

    _apply_identify(stars, [(old, new)], [])

    assert stars.starred() == {"a.mkv"}
    assert other.starred() == set()


def test_following_a_move_does_not_load_waveforms(stars):
    stars.obs.add(ObsLibPeaks(folder_id=7, rel_path="b.mp3", buckets=b"wave"))
    stars.obs.commit()
    seen = []
    engine = stars.obs.get_bind()

    def record(_conn, _cursor, statement, *_):
        seen.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        observatory_repath.follow_moves(
            PathMap(files={str(stars.root / "a.mkv"): str(stars.root / "c.mkv")})
        )
    finally:
        event.remove(engine, "before_cursor_execute", record)

    assert any("obs_lib_peaks" in s for s in seen)
    assert not any("buckets" in s for s in seen)


@pytest.mark.parametrize("by_hand", [False, True])
def test_moving_a_show_to_another_library_keeps_its_star(stars, show, other, monkeypatch, by_hand):
    monkeypatch.setattr(show_relocate, "SessionLocal", stars.db)
    with stars.db() as db:
        row = db.get(Show, show.id)
        if by_hand:
            os.rename(row.folder, other.root / "Alpha")
            show_relocate.adopt(db, row, str(other.root / "Alpha"))
        else:
            show_relocate._run(show.id, str(other.root), show_relocate.Progress("", ""))
        db.expire_all()
        path = db.get(ShowVideo, show.video).path

    assert path.startswith(f"{other.root}/Alpha/") and os.path.isfile(path)
    assert stars.starred() == set()
    assert other.starred() == {os.path.relpath(path, other.root)}
