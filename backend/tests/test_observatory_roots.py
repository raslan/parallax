"""The Observatory library lifecycle (soft remove, revive, delete the kept data) on a private
observatory database."""

import pytest
from sqlalchemy import func, select

from app.models.observatory import (
    ObsEntry,
    ObsFavorite,
    ObsFolderAlias,
    ObsFolderColor,
    ObsFolderCover,
    ObsPeaks,
    ObsRoot,
)
from app.services import observatory_roots as roots


def _count(db, model, root_id):
    return db.scalar(select(func.count()).select_from(model).where(model.root_id == root_id))


def _library(db, tmp_path, name="lib"):
    """A root with one row of everything that belongs to it."""
    folder = tmp_path / name
    folder.mkdir()
    root = roots.add_root(db, str(folder))
    rid = root.id
    db.add(
        ObsEntry(
            root_id=rid, rel_path="a.jpg", folder="", name="a.jpg", name_key="a.jpg", kind="image"
        )
    )
    db.add(ObsPeaks(root_id=rid, rel_path="x.mp3", failed=False))
    db.add(ObsFolderColor(root_id=rid, folder="", cover_rel_path="a.jpg", src_sig="1:1"))
    db.add(ObsFolderCover(root_id=rid, folder="", cover_rel_path="a.jpg"))
    db.add(ObsFavorite(root_id=rid, rel_path="a.jpg"))
    db.add(ObsFolderAlias(root_id=rid, folder="", name="Mine"))
    root.audio_start = "2026-01-01"
    root.last_scan_status = "ok"
    root.last_scan_at = "2026-01-01T00:00:00"
    db.commit()
    return rid, folder


def test_remove_keep_leaves_only_your_data(obs_db, tmp_path):
    rid, folder = _library(obs_db, tmp_path)
    roots.remove_root(obs_db, rid, keep=True)
    for model in (ObsEntry, ObsPeaks, ObsFolderColor, ObsFolderCover):
        assert _count(obs_db, model, rid) == 0, model
    assert _count(obs_db, ObsFavorite, rid) == 1
    assert _count(obs_db, ObsFolderAlias, rid) == 1
    row = obs_db.get(ObsRoot, rid)
    assert row.removed_at is not None
    assert row.audio_start is None and row.last_scan_at is None and row.last_scan_status is None
    assert folder.is_dir()  # the media folder itself is never touched


def test_remove_without_keep_deletes_everything(obs_db, tmp_path):
    rid, _ = _library(obs_db, tmp_path)
    roots.remove_root(obs_db, rid, keep=False)
    assert _count(obs_db, ObsFavorite, rid) == 0
    assert _count(obs_db, ObsFolderAlias, rid) == 0
    assert obs_db.get(ObsRoot, rid) is None


def test_a_removed_root_is_hidden(obs_db, tmp_path):
    rid, _ = _library(obs_db, tmp_path)
    roots.remove_root(obs_db, rid, keep=True)
    assert roots.list_roots(obs_db) == []
    assert [r.id for r in roots.list_roots(obs_db, include_removed=True)] == [rid]
    with pytest.raises(roots.UnknownRoot):
        roots.find_root(obs_db, rid)
    assert roots.find_root(obs_db, None) is None


def test_adding_a_removed_folder_again_revives_it(obs_db, tmp_path):
    rid, folder = _library(obs_db, tmp_path)
    roots.remove_root(obs_db, rid, keep=True)
    again = roots.add_root(obs_db, str(folder))
    assert again.id == rid and again.removed_at is None and again.audio_start is None
    assert _count(obs_db, ObsFavorite, rid) == 1
    assert [r.id for r in roots.list_roots(obs_db)] == [rid]


def test_a_folder_overlapping_a_removed_one_is_accepted(obs_db, tmp_path):
    rid, folder = _library(obs_db, tmp_path)
    roots.remove_root(obs_db, rid, keep=True)
    inner = folder / "inner"
    inner.mkdir()
    other = roots.add_root(obs_db, str(inner))
    assert other.id != rid


def test_restore_revives_and_refuses_a_vanished_folder(obs_db, tmp_path):
    rid, folder = _library(obs_db, tmp_path)
    roots.remove_root(obs_db, rid, keep=True)
    assert roots.restore_root(obs_db, rid).removed_at is None
    roots.remove_root(obs_db, rid, keep=True)
    folder.rmdir()
    with pytest.raises(roots.CatalogueError) as err:
        roots.restore_root(obs_db, rid)
    assert err.value.status == 409 and "folder" in str(err.value).lower()
    assert obs_db.get(ObsRoot, rid).removed_at is not None


def test_restore_refuses_a_folder_that_now_overlaps(obs_db, tmp_path):
    rid, folder = _library(obs_db, tmp_path)
    roots.remove_root(obs_db, rid, keep=True)
    roots.add_root(obs_db, str(tmp_path))  # holds the removed one
    with pytest.raises(roots.RootOverlaps):
        roots.restore_root(obs_db, rid)


def test_delete_removed_data_refuses_a_live_root(obs_db, tmp_path):
    rid, _ = _library(obs_db, tmp_path)
    with pytest.raises(roots.NotRemoved) as err:
        roots.delete_removed_data(obs_db, rid)
    assert err.value.status == 409 and err.value.code == "not_removed"
    roots.remove_root(obs_db, rid, keep=True)
    roots.delete_removed_data(obs_db, rid)
    assert obs_db.get(ObsRoot, rid) is None
    assert _count(obs_db, ObsFavorite, rid) == 0


def test_removed_roots_count_favorites_and_names(obs_db, tmp_path):
    rid, folder = _library(obs_db, tmp_path)
    obs_db.add(ObsFavorite(root_id=rid, rel_path="b.jpg"))
    obs_db.commit()
    live, _ = _library(obs_db, tmp_path, "live")
    roots.remove_root(obs_db, rid, keep=True)
    [one] = roots.removed_roots(obs_db)
    assert (one.id, one.path, one.name, one.favorites, one.names) == (
        rid,
        str(folder.resolve()),
        "lib",
        2,
        1,
    )
    assert live not in {r.id for r in roots.removed_roots(obs_db)}


def test_the_column_guards_add_the_new_columns():
    from app.observatory_db import _COLUMN_GUARDS

    assert ("obs_root", "removed_at", "VARCHAR(32)") in _COLUMN_GUARDS
    assert ("obs_root", "audio_start", "TEXT") in _COLUMN_GUARDS
