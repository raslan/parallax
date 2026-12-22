import unicodedata
from datetime import datetime

import pytest

from app.models.observatory import (
    ObsLibAlias,
    ObsLibColor,
    ObsLibCover,
    ObsLibFavorite,
    ObsLibPeaks,
)
from app.services.folder_paths import PathMap
from app.services.observatory_repath import repath_observatory

OLD = datetime(2020, 1, 1)
NEW = datetime(2025, 1, 1)


def _add(db, *rows):
    db.add_all(rows)
    db.commit()


def _repath(db, moves, folders=((1, "/m"),)):
    repath_observatory(db, folders, moves)
    db.commit()
    db.expire_all()


def _favorites(db):
    return sorted((r.folder_id, r.rel_path, r.created_at) for r in db.query(ObsLibFavorite))


def _aliases(db):
    return {(r.folder_id, r.folder): r.name for r in db.query(ObsLibAlias)}


def _covers(db):
    return {(r.folder_id, r.folder): r.cover_rel_path for r in db.query(ObsLibCover)}


def test_favorite_keeps_its_date(obs_db):
    _add(obs_db, ObsLibFavorite(folder_id=1, rel_path="a/x.jpg", created_at=OLD))
    _repath(obs_db, PathMap(dirs={"/m/a": "/m/b"}))
    assert _favorites(obs_db) == [(1, "b/x.jpg", OLD)]


def test_alias_cover_colour_and_peaks_move(obs_db):
    _add(
        obs_db,
        ObsLibAlias(folder_id=1, folder="a", name="A"),
        ObsLibCover(folder_id=1, folder="a", cover_rel_path="a/x.jpg", color="#112233"),
        ObsLibColor(folder_id=1, folder="a/s", cover_rel_path="a/s/y.jpg", src_sig="1:2"),
        ObsLibPeaks(folder_id=1, rel_path="a/z.mp3", buckets=b"p"),
    )
    _repath(obs_db, PathMap(dirs={"/m/a": "/m/b"}))
    assert _aliases(obs_db) == {(1, "b"): "A"}
    assert _covers(obs_db) == {(1, "b"): "b/x.jpg"}
    assert [(r.folder, r.cover_rel_path) for r in obs_db.query(ObsLibColor)] == [
        ("b/s", "b/s/y.jpg")
    ]
    assert [(r.rel_path, r.buckets) for r in obs_db.query(ObsLibPeaks)] == [("b/z.mp3", b"p")]


def test_a_cover_follows_its_file_when_its_folder_stays(obs_db):
    _add(obs_db, ObsLibCover(folder_id=1, folder="", cover_rel_path="a/x.jpg"))
    _repath(obs_db, PathMap(dirs={"/m/a": "/m/b"}))
    assert _covers(obs_db) == {(1, ""): "b/x.jpg"}


def test_every_library_folder_containing_the_path_is_rewritten(obs_db):
    _add(
        obs_db,
        ObsLibFavorite(folder_id=1, rel_path="a/c/x.jpg", created_at=OLD),
        ObsLibFavorite(folder_id=2, rel_path="c/x.jpg", created_at=OLD),
        ObsLibFavorite(folder_id=3, rel_path="c/x.jpg", created_at=OLD),
    )
    folders = ((1, "/m"), (2, "/m/a"), (3, "/other"))
    _repath(obs_db, PathMap(dirs={"/m/a/c": "/m/a/d"}), folders)
    assert [(i, rel) for i, rel, _ in _favorites(obs_db)] == [
        (1, "a/d/x.jpg"),
        (2, "d/x.jpg"),
        (3, "c/x.jpg"),
    ]


def test_merge_destination_alias_and_cover_win(obs_db):
    _add(
        obs_db,
        ObsLibAlias(folder_id=1, folder="a", name="from a"),
        ObsLibAlias(folder_id=1, folder="b", name="from b"),
        ObsLibCover(folder_id=1, folder="a", cover_rel_path="a/x.jpg"),
        ObsLibCover(folder_id=1, folder="b", cover_rel_path="b/y.jpg"),
        ObsLibFavorite(folder_id=1, rel_path="a/x.jpg", created_at=OLD),
        ObsLibFavorite(folder_id=1, rel_path="b/x.jpg", created_at=NEW),
    )
    _repath(obs_db, PathMap(files={"/m/a/x.jpg": "/m/b/x.jpg"}, folders={"/m/a": "/m/b"}))
    assert _aliases(obs_db) == {(1, "b"): "from b"}
    assert _covers(obs_db) == {(1, "b"): "b/y.jpg"}
    assert _favorites(obs_db) == [(1, "b/x.jpg", OLD)]


def _rows_at(db, folder, name, date):
    _add(
        db,
        ObsLibAlias(folder_id=1, folder=folder, name=name),
        ObsLibCover(folder_id=1, folder=folder, cover_rel_path=f"{folder}/{name}.jpg"),
        ObsLibColor(folder_id=1, folder=folder, cover_rel_path=f"{folder}/x.jpg", src_sig=name),
        ObsLibPeaks(folder_id=1, rel_path=f"{folder}/z.mp3", buckets=name.encode()),
        ObsLibFavorite(folder_id=1, rel_path=f"{folder}/x.jpg", created_at=date),
    )


def _assert_only(db, folder, name, date):
    assert _aliases(db) == {(1, folder): name}
    assert _covers(db) == {(1, folder): f"{folder}/{name}.jpg"}
    assert [(r.folder, r.src_sig) for r in db.query(ObsLibColor)] == [(folder, name)]
    assert [(r.rel_path, r.buckets) for r in db.query(ObsLibPeaks)] == [
        (f"{folder}/z.mp3", name.encode())
    ]
    assert _favorites(db) == [(1, f"{folder}/x.jpg", date)]


def test_rename_onto_a_stale_key_replaces_it(obs_db):
    _rows_at(obs_db, "a", "live", NEW)
    _rows_at(obs_db, "b", "stale", OLD)
    _repath(obs_db, PathMap(dirs={"/m/a": "/m/b"}))
    _assert_only(obs_db, "b", "live", OLD)


@pytest.mark.parametrize(("source", "target"), [("a/s", "b/s"), ("a/s/t", "b/s/t")])
def test_a_merge_into_a_new_subfolder_replaces_a_stale_key(obs_db, source, target):
    _rows_at(obs_db, source, "live", NEW)
    _rows_at(obs_db, target, "stale", OLD)
    moves = PathMap(
        files={f"/m/{source}/{n}": f"/m/{target}/{n}" for n in ("x.jpg", "z.mp3", "live.jpg")},
        folders={f"/m/{source}": f"/m/{target}"},
        fresh=frozenset({"/m/b/s"}),
    )
    _repath(obs_db, moves)
    _assert_only(obs_db, target, "live", OLD)


def test_two_folders_merged_into_one_leave_one_row(obs_db):
    _add(
        obs_db,
        ObsLibAlias(folder_id=1, folder="a", name="from a"),
        ObsLibAlias(folder_id=1, folder="c", name="from c"),
    )
    _repath(obs_db, PathMap(folders={"/m/a": "/m/b", "/m/c": "/m/b"}))
    assert list(_aliases(obs_db)) == [(1, "b")]


def test_a_folder_source_moves_no_file_key(obs_db):
    _add(
        obs_db,
        ObsLibFavorite(folder_id=1, rel_path="a/gone.jpg", created_at=OLD),
        ObsLibPeaks(folder_id=1, rel_path="a/gone.mp3"),
        ObsLibCover(folder_id=1, folder="a", cover_rel_path="a/gone.jpg"),
    )
    _repath(obs_db, PathMap(folders={"/m/a": "/m/b"}))
    assert [rel for _, rel, _ in _favorites(obs_db)] == ["a/gone.jpg"]
    assert [r.rel_path for r in obs_db.query(ObsLibPeaks)] == ["a/gone.mp3"]
    assert _covers(obs_db) == {(1, "b"): "a/gone.jpg"}


def test_nested_library_root_move_keeps_relative_keys(obs_db):
    _add(
        obs_db,
        ObsLibFavorite(folder_id=2, rel_path="x.jpg", created_at=OLD),
        ObsLibAlias(folder_id=2, folder="", name="top"),
        ObsLibAlias(folder_id=2, folder="s", name="S"),
    )
    _repath(obs_db, PathMap(dirs={"/m/a": "/m/b"}), ((2, "/m/a/n"),))
    assert _favorites(obs_db) == [(2, "x.jpg", OLD)]
    assert _aliases(obs_db) == {(2, ""): "top", (2, "s"): "S"}


def test_a_key_moved_out_of_the_library_folder_stays(obs_db):
    _add(obs_db, ObsLibFavorite(folder_id=1, rel_path="x.jpg", created_at=OLD))
    _repath(obs_db, PathMap(files={"/m/a/x.jpg": "/m/b/x.jpg"}), ((1, "/m/a"),))
    assert [rel for _, rel, _ in _favorites(obs_db)] == ["x.jpg"]


def test_nfd_disk_spellings_move_nfc_keys(obs_db):
    nfd, nfc = (unicodedata.normalize(f, "Café") for f in ("NFD", "NFC"))
    _add(obs_db, ObsLibFavorite(folder_id=1, rel_path=f"{nfc}/x.jpg", created_at=OLD))
    _repath(obs_db, PathMap(files={f"/m/{nfd}/x.jpg": f"/m/b/{nfd}.jpg"}))
    assert [rel for _, rel, _ in _favorites(obs_db)] == [f"b/{nfc}.jpg"]


def test_repath_does_not_commit_and_reruns_clean(obs_db):
    moves = PathMap(dirs={"/m/a": "/m/b"})
    _add(obs_db, ObsLibFavorite(folder_id=1, rel_path="a/x.jpg", created_at=OLD))
    repath_observatory(obs_db, [(1, "/m")], moves)
    obs_db.rollback()
    assert [rel for _, rel, _ in _favorites(obs_db)] == ["a/x.jpg"]
    _repath(obs_db, moves)
    _repath(obs_db, moves)
    assert _favorites(obs_db) == [(1, "b/x.jpg", OLD)]
