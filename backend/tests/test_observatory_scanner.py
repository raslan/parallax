"""Observatory scanner: the catalogue stays true to the root, and an unreachable root never
costs the catalogue a row. Tiny synthetic files in tmp dirs and a private obs database only."""

import asyncio
import json
import os
import shutil
import time
import unicodedata
from datetime import UTC, datetime

import pytest
from PIL import Image

from app.models.job import Job, JobStatus, JobType
from app.models.observatory import ObsEntry, ObsFavorite, ObsFolderAlias, ObsFolderCover, ObsRoot
from app.services import observatory_roots as roots
from app.services import observatory_scan_job as scan_job
from app.services import observatory_scanner as sc
from app.services import observatory_user_data as ud
from tests.image_samples import make_exif
from tests.media_fakes import audio_probe, video_probe

NEVER = lambda: False  # noqa: E731


def _write(root, rel, data=b"x"):
    path = os.path.join(root, *rel.split("/"))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    return path


def _jpeg(root, rel, size=(40, 20), orientation=None):
    path = _write(root, rel)
    Image.new("RGB", size, (9, 9, 9)).save(
        path, format="JPEG", exif=make_exif(orientation).tobytes()
    )
    return path


def _rid(db, path):
    """The id of the root at `path`, added on first use."""
    row = db.query(ObsRoot).filter_by(path=os.path.realpath(path)).first()
    return row.id if row is not None else roots.add_root(db, path).id


def _scan(path, db, should_cancel, on_progress=None):
    return sc.scan_root(_rid(db, path), db, should_cancel, on_progress)


def _rows(db, path=None):
    stmt = db.query(ObsEntry)
    if path is not None:
        stmt = stmt.filter(ObsEntry.root_id == _rid(db, path))
    return {e.rel_path: e for e in stmt.all()}


def test_a_file_is_stamped_when_first_seen_and_keeps_it_across_rescans(obs_db, tmp_path):
    root = str(tmp_path)
    _jpeg(root, "a.jpg")
    before = time.time()
    _scan(root, obs_db, NEVER)
    first = _rows(obs_db)["a.jpg"].added_at
    assert first is not None and before <= first <= time.time()

    # The file changes on disk (re-probed and updated) and a second file appears: only the new
    # one gets a new stamp.
    os.utime(os.path.join(root, "a.jpg"), (1, 1))
    _jpeg(root, "b.jpg")
    _scan(root, obs_db, NEVER)
    rows = _rows(obs_db)
    assert rows["a.jpg"].added_at == first
    assert rows["b.jpg"].added_at is not None and rows["b.jpg"].added_at >= first


def test_new_files_are_inserted_with_their_metadata(obs_db, tmp_path, probes, audio_probes):
    root = str(tmp_path)
    v = _write(root, "trips/clip.mp4")
    a = _write(root, "audio/talk.mp3")
    _jpeg(root, "trips/pic.jpg", size=(40, 20))
    _write(root, "notes.txt")
    probes[v] = video_probe(duration=12.5, width=1920, height=1080)
    audio_probes[a] = audio_probe(duration=61.0)

    res = _scan(root, obs_db, NEVER)

    assert (res.added, res.updated, res.removed, res.status) == (3, 0, 0, "ok")
    rows = _rows(obs_db)
    assert set(rows) == {"trips/clip.mp4", "audio/talk.mp3", "trips/pic.jpg"}
    clip = rows["trips/clip.mp4"]
    assert (clip.kind, clip.folder, clip.name) == ("video", "trips", "clip.mp4")
    assert (clip.width, clip.height, clip.duration) == (1920, 1080, 12.5)
    assert rows["audio/talk.mp3"].kind == "audio" and rows["audio/talk.mp3"].duration == 61.0
    pic = rows["trips/pic.jpg"]
    assert (pic.kind, pic.width, pic.height) == ("image", 40, 20)
    assert pic.taken_at is not None  # EXIF DateTimeOriginal


def test_root_level_file_has_the_root_folder_key(obs_db, tmp_path):
    _jpeg(str(tmp_path), "top.jpg")
    _scan(str(tmp_path), obs_db, NEVER)
    assert _rows(obs_db)["top.jpg"].folder == ""


def test_changed_mtime_updates_and_unchanged_is_not_reprobed(obs_db, tmp_path, probes):
    root = str(tmp_path)
    v = _write(root, "c.mp4")
    probes[v] = video_probe(duration=5.0)
    _scan(root, obs_db, NEVER)

    probes[v] = video_probe(duration=99.0)  # the file did not change, so this must not be read
    res = _scan(root, obs_db, NEVER)
    assert (res.added, res.updated) == (0, 0)
    assert _rows(obs_db)["c.mp4"].duration == 5.0

    os.utime(v, (1_000_000, 1_000_000))
    res = _scan(root, obs_db, NEVER)
    assert (res.added, res.updated) == (0, 1)
    row = _rows(obs_db)["c.mp4"]
    assert row.duration == 99.0 and row.mtime == 1_000_000


def test_a_deleted_file_loses_its_row_and_a_returning_one_is_new(obs_db, tmp_path):
    root = str(tmp_path)
    keep = _write(root, "keep.mp4")
    gone = _write(root, "gone.mp4")
    _scan(root, obs_db, NEVER)

    os.remove(gone)
    res = _scan(root, obs_db, NEVER)
    assert (res.added, res.updated, res.removed, res.status) == (0, 0, 1, "ok")
    assert set(_rows(obs_db)) == {"keep.mp4"}
    assert os.path.exists(keep)

    # Scanning again does not count it twice.
    assert _scan(root, obs_db, NEVER).removed == 0

    _write(root, "gone.mp4")
    res = _scan(root, obs_db, NEVER)
    assert res.added == 1 and not _rows(obs_db)["gone.mp4"].missing


def test_a_root_that_does_not_exist_is_unavailable_and_changes_nothing(obs_db, tmp_path):
    root = str(tmp_path / "nas")
    os.makedirs(root)
    _write(root, "a.mp4")
    _scan(root, obs_db, NEVER)
    before = {k: (v.missing, v.mtime) for k, v in _rows(obs_db).items()}

    os.remove(os.path.join(root, "a.mp4"))
    os.rmdir(root)
    res = _scan(root, obs_db, NEVER)

    assert res.status == "unavailable" and (res.added, res.updated, res.removed) == (0, 0, 0)
    assert {k: (v.missing, v.mtime) for k, v in _rows(obs_db).items()} == before


def test_a_root_that_is_a_file_or_unknown_is_unavailable(obs_db, tmp_path):
    f = _write(str(tmp_path), "plain.txt")
    assert _scan(f, obs_db, NEVER).status == "unavailable"
    assert sc.scan_root(9999, obs_db, NEVER).status == "unavailable"  # no such root


def test_an_empty_root_with_a_populated_catalogue_is_unavailable(obs_db, tmp_path):
    root = str(tmp_path / "mnt")
    os.makedirs(root)
    _write(root, "a.mp4")
    _write(root, "b/c.mp4")
    _scan(root, obs_db, NEVER)
    os.remove(os.path.join(root, "a.mp4"))
    os.remove(os.path.join(root, "b", "c.mp4"))
    os.rmdir(os.path.join(root, "b"))  # the drive is "mounted" but shows nothing

    res = _scan(root, obs_db, NEVER)

    assert res.status == "unavailable" and res.removed == 0
    assert [e.missing for e in obs_db.query(ObsEntry)] == [False, False]


def test_an_empty_root_with_an_empty_catalogue_is_just_ok(obs_db, tmp_path):
    res = _scan(str(tmp_path), obs_db, NEVER)
    assert (res.status, res.added, res.removed) == ("ok", 0, 0)


@pytest.mark.skipif(os.geteuid() == 0, reason="root ignores file permissions")
def test_an_unreadable_subfolder_does_not_flag_its_files_missing(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "open/a.mp4")
    _write(root, "locked/b.mp4")
    _scan(root, obs_db, NEVER)
    os.chmod(os.path.join(root, "locked"), 0)
    try:
        res = _scan(root, obs_db, NEVER)
    finally:
        os.chmod(os.path.join(root, "locked"), 0o755)
    assert res.status == "ok" and res.removed == 0
    assert all(not e.missing for e in obs_db.query(ObsEntry))


def test_symlinks_and_hidden_entries_are_skipped(obs_db, tmp_path):
    root = str(tmp_path / "root")
    outside = str(tmp_path / "outside")
    _write(root, "real.mp4")
    _write(root, ".hidden/secret.mp4")
    _write(root, "visible/.dot.mp4")
    _write(outside, "far.mp4")
    os.symlink(os.path.join(outside, "far.mp4"), os.path.join(root, "link.mp4"))
    os.symlink(outside, os.path.join(root, "linkdir"))

    _scan(root, obs_db, NEVER)

    assert set(_rows(obs_db)) == {"real.mp4"}


@pytest.mark.parametrize("orientation,expected", [(None, (40, 20)), (1, (40, 20)), (6, (20, 40))])
def test_exif_rotated_images_swap_width_and_height(obs_db, tmp_path, orientation, expected):
    _jpeg(str(tmp_path), "p.jpg", size=(40, 20), orientation=orientation)
    _scan(str(tmp_path), obs_db, NEVER)
    row = _rows(obs_db)["p.jpg"]
    assert (row.width, row.height) == expected
    assert row.orientation == orientation


def test_non_ascii_and_long_names_round_trip(obs_db, tmp_path):
    root = str(tmp_path)
    # 300+ characters in all, each path component within the filesystem's 255 byte limit.
    long_name = "d" * 100 + "/" + "L" * 196 + ".mp4"
    nfc = unicodedata.normalize("NFC", "café/日本語 🎬.mp4")
    _write(root, long_name)
    _write(root, nfc)

    _scan(root, obs_db, NEVER)

    rows = _rows(obs_db)
    assert long_name in rows and rows[long_name].name == long_name.split("/")[1]
    assert nfc in rows and rows[nfc].folder == "café" and rows[nfc].name == "日本語 🎬.mp4"


def test_names_are_stored_nfc_like_user_data_keys(obs_db, tmp_path):
    nfd = unicodedata.normalize("NFD", "é.mp4")
    _write(str(tmp_path), nfd)
    _scan(str(tmp_path), obs_db, NEVER)
    assert list(_rows(obs_db)) == [ud.normalize_rel(nfd)] == [unicodedata.normalize("NFC", nfd)]


def test_a_name_that_cannot_be_a_key_is_skipped_not_fatal(obs_db, tmp_path):
    _write(str(tmp_path), "bad\\name.mp4")
    _write(str(tmp_path), "good.mp4")
    res = _scan(str(tmp_path), obs_db, NEVER)
    assert res.added == 1 and res.skipped == 1 and list(_rows(obs_db)) == ["good.mp4"]


def test_a_probe_failure_still_records_the_entry_and_the_scan_continues(
    obs_db, tmp_path, monkeypatch, probes
):
    root = str(tmp_path)
    zero = _write(root, "zero.jpg", b"")
    _write(root, "corrupt.jpg", b"not a jpeg")
    boom = _write(root, "boom.mp4")
    ok = _write(root, "ok.mp4")
    probes[ok] = video_probe(width=640, height=360)

    from app.services import scanner

    real = scanner.probe_metadata

    def flaky(path):
        if path == boom:
            raise RuntimeError("ffprobe blew up")
        return real(path)

    monkeypatch.setattr(scanner, "probe_metadata", flaky)

    res = _scan(root, obs_db, NEVER)

    assert res.added == 4 and res.status == "ok"
    rows = _rows(obs_db)
    for name in ("zero.jpg", "corrupt.jpg", "boom.mp4"):
        r = rows[name]
        assert (r.width, r.height, r.duration) == (None, None, None)
        assert r.size >= 0 and r.mtime > 0 and r.kind in ("image", "video")
    assert rows["zero.jpg"].size == 0
    assert (rows["ok.mp4"].width, rows["ok.mp4"].height) == (640, 360)
    assert os.path.getsize(zero) == 0  # the media is never touched


def test_a_probe_failure_on_a_rescan_keeps_known_metadata(obs_db, tmp_path, probes):
    root = str(tmp_path)
    v = _write(root, "c.mp4")
    probes[v] = video_probe(duration=5.0, width=100, height=50)
    _scan(root, obs_db, NEVER)
    probes[v] = {}  # a transient ffprobe failure
    os.utime(v, (2_000_000, 2_000_000))
    _scan(root, obs_db, NEVER)
    row = _rows(obs_db)["c.mp4"]
    assert row.mtime == 2_000_000 and (row.duration, row.width) == (5.0, 100)


def test_a_rescan_drops_stars_of_files_that_are_gone_and_keeps_the_rest(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "old name/x.mp4")
    _write(root, "kept/y.mp4")
    _scan(root, obs_db, NEVER)
    rid = _rid(obs_db, root)
    ud.set_favorite(obs_db, rid, "old name/x.mp4", True)
    ud.set_favorite(obs_db, rid, "kept/y.mp4", True)
    ud.set_alias(obs_db, rid, "kept", "Mine")
    os.rename(os.path.join(root, "old name"), os.path.join(root, "new name"))
    res = _scan(root, obs_db, NEVER)

    assert res.favorites_removed == 1
    assert [f.rel_path for f in obs_db.query(ObsFavorite)] == ["kept/y.mp4"]
    assert [a.name for a in obs_db.query(ObsFolderAlias)] == ["Mine"]  # names are not stars


def test_stars_under_an_unreadable_folder_are_kept(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "open/a.mp4")
    _write(root, "locked/b.mp4")
    _scan(root, obs_db, NEVER)
    ud.set_favorite(obs_db, _rid(obs_db, root), "locked/b.mp4", True)
    os.chmod(os.path.join(root, "locked"), 0)
    try:
        res = _scan(root, obs_db, NEVER)
    finally:
        os.chmod(os.path.join(root, "locked"), 0o755)
    assert res.favorites_removed == 0
    assert [f.rel_path for f in obs_db.query(ObsFavorite)] == ["locked/b.mp4"]


def test_a_folder_that_suddenly_lists_empty_keeps_its_rows_and_stars(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "nas/a.mp4")
    _write(root, "nas/deep/b.mp4")
    _write(root, "local/c.mp4")
    _scan(root, obs_db, NEVER)
    ud.set_favorite(obs_db, _rid(obs_db, root), "nas/a.mp4", True)
    shutil.rmtree(os.path.join(root, "nas"))
    os.makedirs(os.path.join(root, "nas"))  # the mount point is there, the drive is not
    res = _scan(root, obs_db, NEVER)

    assert res.removed == 0 and res.favorites_removed == 0 and res.empty_kept == 1
    assert {"nas/a.mp4", "nas/deep/b.mp4", "local/c.mp4"} <= set(_rows(obs_db))
    assert obs_db.query(ObsFavorite).count() == 1


def test_the_drive_coming_back_changes_nothing_and_a_removed_folder_clears_them(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "nas/a.mp4")
    _write(root, "local/c.mp4")
    _scan(root, obs_db, NEVER)
    shutil.rmtree(os.path.join(root, "nas"))
    os.makedirs(os.path.join(root, "nas"))
    _scan(root, obs_db, NEVER)
    _write(root, "nas/a.mp4")  # the drive is back: nothing was lost
    assert _scan(root, obs_db, NEVER).removed == 0
    assert set(_rows(obs_db)) == {"nas/a.mp4", "local/c.mp4"}
    shutil.rmtree(os.path.join(root, "nas"))  # now the folder itself is gone for good
    assert _scan(root, obs_db, NEVER).removed == 1


def test_names_and_covers_of_folders_that_are_gone_are_dropped(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "Old/a.jpg")
    _write(root, "kept/b.jpg")
    _scan(root, obs_db, NEVER)
    rid = _rid(obs_db, root)
    ud.set_alias(obs_db, rid, "Old", "Holiday")
    ud.set_alias(obs_db, rid, "kept", "Mine")
    ud.set_cover(obs_db, rid, "Old", "Old/a.jpg", None)
    os.rename(os.path.join(root, "Old"), os.path.join(root, "New"))
    res = _scan(root, obs_db, NEVER)

    assert res.names_removed == 2
    assert [a.folder for a in obs_db.query(ObsFolderAlias)] == ["kept"]
    assert obs_db.query(ObsFolderCover).count() == 0


def test_names_stay_when_the_scan_could_not_see_the_folder(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "locked/b.jpg")
    _write(root, "open/a.jpg")
    _scan(root, obs_db, NEVER)
    ud.set_alias(obs_db, _rid(obs_db, root), "locked", "Private")
    os.chmod(os.path.join(root, "locked"), 0)
    try:
        res = _scan(root, obs_db, NEVER)
    finally:
        os.chmod(os.path.join(root, "locked"), 0o755)
    assert res.names_removed == 0
    assert [a.folder for a in obs_db.query(ObsFolderAlias)] == ["locked"]


def test_a_kept_library_added_back_while_its_drive_is_empty_keeps_its_stars(obs_db, tmp_path):
    root = str(tmp_path / "media")
    _write(root, "a/x.mp4")
    _scan(root, obs_db, NEVER)
    rid = _rid(obs_db, root)
    ud.set_favorite(obs_db, rid, "a/x.mp4", True)
    roots.remove_root(obs_db, rid, keep=True)  # entries go, the star stays
    os.remove(os.path.join(root, "a", "x.mp4"))  # the folder is back but holds nothing yet
    assert roots.add_root(obs_db, root).id == rid
    res = sc.scan_root(rid, obs_db, NEVER)
    assert res.status == "unavailable"
    assert [f.rel_path for f in obs_db.query(ObsFavorite)] == ["a/x.mp4"]


def test_an_unavailable_root_drops_no_stars(obs_db, tmp_path):
    root = str(tmp_path / "media")
    _write(root, "a/x.mp4")
    _scan(root, obs_db, NEVER)
    ud.set_favorite(obs_db, _rid(obs_db, root), "a/x.mp4", True)
    os.remove(os.path.join(root, "a", "x.mp4"))  # an empty root is "unavailable", not "deleted"
    res = _scan(root, obs_db, NEVER)
    assert res.status == "unavailable"
    assert obs_db.query(ObsFavorite).count() == 1


@pytest.mark.skipif(os.geteuid() == 0, reason="root can stat anything")
def test_a_file_that_cannot_be_inspected_is_kept_not_deleted(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "dir/a.mp4")
    _write(root, "other/b.mp4")
    _scan(root, obs_db, NEVER)
    ud.set_favorite(obs_db, _rid(obs_db, root), "dir/a.mp4", True)
    os.chmod(os.path.join(root, "dir"), 0o444)  # names can be listed, files cannot be stat'ed
    try:
        res = _scan(root, obs_db, NEVER)
    finally:
        os.chmod(os.path.join(root, "dir"), 0o755)
    assert res.removed == 0 and res.favorites_removed == 0
    assert "dir/a.mp4" in _rows(obs_db)


def test_a_big_tree_scans_in_batches_and_cancel_is_honoured_between_them(
    obs_db, tmp_path, monkeypatch
):
    root = str(tmp_path)
    for d in range(7):
        os.makedirs(os.path.join(root, f"d{d}"))
        for i in range(1000):
            open(os.path.join(root, f"d{d}", f"f{i}.mp4"), "wb").close()
    monkeypatch.setattr(sc, "_probe_video", lambda path: {})
    commits = []
    monkeypatch.setattr(sc, "BATCH_SIZE", 500)
    from sqlalchemy import event

    event.listen(obs_db, "after_commit", lambda s: commits.append(1))

    res = _scan(root, obs_db, NEVER)
    assert res.added == 7000 and obs_db.query(ObsEntry).count() == 7000
    assert len(commits) >= 14  # one per batch

    # Cancel after the second batch.
    obs_db.query(ObsEntry).delete()
    obs_db.commit()

    def after_two_batches():
        return obs_db.query(ObsEntry).count() >= 1000

    res = _scan(root, obs_db, after_two_batches)
    assert res.cancelled is True
    n = obs_db.query(ObsEntry).count()
    assert 0 < n < 7000 and n % 500 == 0


def test_a_cancelled_scan_flags_nothing_missing(obs_db, tmp_path):
    root = str(tmp_path)
    gone = _write(root, "gone.mp4")
    _write(root, "here.mp4")
    _scan(root, obs_db, NEVER)
    os.remove(gone)
    res = _scan(root, obs_db, lambda: True)
    assert res.cancelled and res.removed == 0
    assert all(not e.missing for e in obs_db.query(ObsEntry))


def test_iter_entries_yields_records_without_a_database(tmp_path, probes):
    v = _write(str(tmp_path), "s/c.mp4")
    _write(str(tmp_path), ".h/x.mp4")
    probes[v] = video_probe(width=10, height=20)
    recs = list(sc.iter_entries(str(tmp_path)))
    assert [(r.rel_path, r.kind, r.folder, r.name, r.width) for r in recs] == [
        ("s/c.mp4", "video", "s", "c.mp4", 10)
    ]


# --- meta and the job --------------------------------------------------------


@pytest.fixture
def job_env(fs_db, obs_db, monkeypatch):
    monkeypatch.setattr(scan_job, "SessionLocal", fs_db)
    monkeypatch.setattr(scan_job, "ObsSession", lambda: _Keep(obs_db))
    return fs_db


class _Keep:
    """Hands the job the test's obs session and ignores its close()."""

    def __init__(self, s):
        self._s = s

    def __getattr__(self, name):
        return getattr(self._s, name)

    def close(self):
        pass


def _new_job(factory, root_id=1):
    s = factory()
    job = Job(
        type=JobType.OBSERVATORY_SCAN,
        status=JobStatus.PENDING,
        settings=json.dumps({"root_id": root_id}),
    )
    s.add(job)
    s.commit()
    jid = job.id
    s.close()
    return jid


def _state(factory, jid):
    s = factory()
    try:
        j = s.get(Job, jid)
        return j.status, j.error, j.processed_files
    finally:
        s.close()


def test_scan_job_completes_and_records_meta_only_on_ok(job_env, obs_db, tmp_path):
    root = str(tmp_path / "r")
    _write(root, "a.mp4")
    rid = _rid(obs_db, root)
    jid = _new_job(job_env, rid)

    scan_job.run_scan_job(jid, rid, root)

    status, error, done = _state(job_env, jid)
    assert status == JobStatus.COMPLETED and error is None and done == 1
    row = obs_db.get(ObsRoot, rid)
    stamp = row.last_scan_at
    assert stamp and row.last_scan_status == "ok" and row.path == os.path.realpath(root)

    # The drive goes away: the job fails loudly, the catalogue and last scan stay.
    os.remove(os.path.join(root, "a.mp4"))
    os.rmdir(root)
    jid2 = _new_job(job_env, rid)
    scan_job.run_scan_job(jid2, rid, root)
    status, error, _ = _state(job_env, jid2)
    assert status == JobStatus.FAILED and "not available" in error.lower()
    obs_db.expire_all()
    row = obs_db.get(ObsRoot, rid)
    assert row.last_scan_at == stamp and row.last_scan_status == "unavailable"
    assert [e.missing for e in obs_db.query(ObsEntry)] == [False]


def test_scan_job_fills_folder_colours_and_survives_a_failure(
    job_env, obs_db, tmp_path, monkeypatch
):
    root = str(tmp_path / "r")
    _write(root, "a.mp4")
    rid = _rid(obs_db, root)
    seen = []
    monkeypatch.setattr(scan_job, "fill_colors", lambda db, r, cancel: seen.append(r) or 0)
    scan_job.run_scan_job(_new_job(job_env, rid), rid, root)
    assert seen == [rid]

    def boom(*a):
        raise RuntimeError("colour trouble")

    monkeypatch.setattr(scan_job, "fill_colors", boom)
    jid = _new_job(job_env, rid)
    scan_job.run_scan_job(jid, rid, root)
    assert _state(job_env, jid)[0] == JobStatus.COMPLETED  # a bonus step never fails the scan


def test_scan_job_cancelled_before_it_starts_the_work(job_env, obs_db, tmp_path):
    from app.services.common import request_cancel

    root = str(tmp_path)
    _write(root, "a.mp4")
    rid = _rid(obs_db, root)
    jid = _new_job(job_env, rid)
    request_cancel(jid)
    scan_job.run_scan_job(jid, rid, root)
    assert _state(job_env, jid)[0] == JobStatus.CANCELLED
    assert obs_db.get(ObsRoot, rid).last_scan_at is None


def test_scan_job_crash_fails_the_row(job_env, obs_db, tmp_path, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("disk on fire")

    monkeypatch.setattr(scan_job, "scan_root", boom)
    rid = _rid(obs_db, str(tmp_path))
    jid = _new_job(job_env, rid)
    scan_job.run_scan_job(jid, rid, str(tmp_path))
    status, error, _ = _state(job_env, jid)
    assert status == JobStatus.FAILED and "disk on fire" in error


def test_a_second_enqueue_while_one_is_active_is_refused(fs_db, monkeypatch, tmp_path):
    queued = []

    async def fake_enqueue(job_id, fn, *args):
        queued.append((job_id, fn, args))

    import app.queue

    monkeypatch.setattr(app.queue, "enqueue", fake_enqueue)

    async def enqueue_scan(db, root_id, path):  # what the routes do: create the row, then queue it
        job_id = scan_job.create_scan_job(db, root_id)
        await scan_job.queue_scan(job_id, root_id, path)
        return job_id

    s = fs_db()
    first = asyncio.run(enqueue_scan(s, 1, str(tmp_path)))
    with pytest.raises(scan_job.ScanAlreadyActive):
        asyncio.run(enqueue_scan(s, 1, str(tmp_path)))
    assert len(queued) == 1 and queued[0][0] == first and queued[0][2] == (first, 1, str(tmp_path))
    # Another root is not blocked by root 1's scan.
    second = asyncio.run(enqueue_scan(s, 2, str(tmp_path)))
    assert second != first and len(queued) == 2
    assert scan_job.active_root_ids(s) == {1, 2}
    assert scan_job.scan_active(s, 2) and not scan_job.scan_active(s, 3)

    job = s.get(Job, first)
    job.status = JobStatus.COMPLETED
    s.commit()
    assert asyncio.run(enqueue_scan(s, 1, str(tmp_path))) != first
    s.close()


# --- on-disk spelling, a changed root, the catalogue reset -------------------


def test_an_nfd_named_file_keeps_its_on_disk_path(obs_db, tmp_path):
    root = str(tmp_path)
    nfd = unicodedata.normalize("NFD", "café/é.mp4")
    nfc = unicodedata.normalize("NFC", nfd)
    assert nfd != nfc
    _write(root, nfd)
    _write(root, "plain.mp4")

    _scan(root, obs_db, NEVER)

    rows = _rows(obs_db)
    assert rows[nfc].rel_path == nfc and rows[nfc].disk_rel == nfd
    assert os.path.exists(os.path.join(root, rows[nfc].disk_rel))
    assert rows["plain.mp4"].disk_rel is None

    # The on-disk spelling is refreshed even when the file itself did not change.
    obs_db.query(ObsEntry).update({ObsEntry.disk_rel: None})
    obs_db.commit()
    res = _scan(root, obs_db, NEVER)
    assert res.updated == 1 and _rows(obs_db)[nfc].disk_rel == nfd


def test_nfc_and_nfd_spellings_of_one_name_do_not_abort_the_scan(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, unicodedata.normalize("NFC", "é.mp4"), b"nfc")
    _write(root, unicodedata.normalize("NFD", "é.mp4"), b"nfd-longer")
    _write(root, "other.mp4")

    res = _scan(root, obs_db, NEVER)

    assert res.status == "ok" and res.added == 2 and res.skipped == 1
    assert set(_rows(obs_db)) == {unicodedata.normalize("NFC", "é.mp4"), "other.mp4"}
    assert _scan(root, obs_db, NEVER).skipped == 1  # and again, no crash


@pytest.mark.skipif(os.geteuid() == 0, reason="root ignores file permissions")
def test_an_unreadable_nfd_folder_does_not_flag_its_files_missing(obs_db, tmp_path):
    root = str(tmp_path)
    nfd = unicodedata.normalize("NFD", "é")
    _write(root, f"{nfd}/a.mp4")
    _write(root, "visible.mp4")  # so the root is not "empty"
    _scan(root, obs_db, NEVER)
    os.chmod(os.path.join(root, nfd), 0)
    try:
        res = _scan(root, obs_db, NEVER)
    finally:
        os.chmod(os.path.join(root, nfd), 0o755)
    assert res.status == "ok" and res.removed == 0


def test_a_root_whose_path_moved_since_the_job_was_queued_is_refused(job_env, obs_db, tmp_path):
    a, b = str(tmp_path / "a"), str(tmp_path / "b")
    _write(a, "x.mp4")
    _write(b, "y.mp4")
    rid = _rid(obs_db, a)
    scan_job.run_scan_job(_new_job(job_env, rid), rid, a)
    stamp = obs_db.get(ObsRoot, rid).last_scan_at
    before = {k: (v.mtime, v.missing) for k, v in _rows(obs_db).items()}

    jid = _new_job(job_env, rid)
    scan_job.run_scan_job(jid, rid, b)  # queued for b, but the root still points at a

    status, error, _ = _state(job_env, jid)
    assert status == JobStatus.FAILED
    assert (
        error
        == "The Observatory folder changed. Choose it again in Observatory settings to rescan."
    )
    obs_db.expire_all()
    row = obs_db.get(ObsRoot, rid)
    assert row.last_scan_status == "root_changed" and row.last_scan_at == stamp
    assert row.path == os.path.realpath(a)
    assert {k: (v.mtime, v.missing) for k, v in _rows(obs_db).items()} == before
    # The same folder spelled another way is not a change.
    link = str(tmp_path / "alias")
    os.symlink(a, link)
    ok = _new_job(job_env, rid)
    scan_job.run_scan_job(ok, rid, link)
    assert _state(job_env, ok)[0] == JobStatus.COMPLETED


def test_a_job_for_a_root_that_no_longer_exists_fails_without_scanning(job_env, obs_db, tmp_path):
    jid = _new_job(job_env, 4242)
    scan_job.run_scan_job(jid, 4242, str(tmp_path))
    assert _state(job_env, jid)[0] == JobStatus.FAILED


def test_reset_catalogue_clears_derived_data_only(obs_db, tmp_path):
    from app.models.observatory import ObsPeaks

    _write(str(tmp_path), "a.mp4")
    _scan(str(tmp_path), obs_db, NEVER)
    rid = _rid(obs_db, str(tmp_path))
    obs_db.add(ObsPeaks(root_id=rid, rel_path="a.mp4", buckets=b"x", failed=False))
    obs_db.commit()
    ud.set_favorite(obs_db, rid, "a.mp4", True)
    ud.set_alias(obs_db, rid, "", "Home")
    roots.record_scan(obs_db, rid, "ok", ok=True)

    roots.reset_catalogue(obs_db, rid)

    row = obs_db.get(ObsRoot, rid)
    assert obs_db.query(ObsEntry).count() == 0 and obs_db.query(ObsPeaks).count() == 0
    assert row.last_scan_at is None and row.last_scan_status is None
    assert row.path == os.path.realpath(str(tmp_path))  # no new path: the folder is kept
    assert [f.rel_path for f in obs_db.query(ObsFavorite)] == ["a.mp4"]
    assert [(a.folder, a.name) for a in obs_db.query(ObsFolderAlias)] == [("", "Home")]


def test_reset_with_a_new_path_lets_the_next_scan_proceed(obs_db, tmp_path):
    old, new = str(tmp_path / "old"), str(tmp_path / "new")
    _write(old, "a.mp4")
    _write(new, "a.mp4")
    _write(new, "b.mp4")
    rid = _rid(obs_db, old)
    assert sc.scan_root(rid, obs_db, NEVER).status == "ok"
    ud.set_favorite(obs_db, rid, "a.mp4", True)
    ud.set_alias(obs_db, rid, "", "Home")
    ud.set_cover(obs_db, rid, "", "a.mp4", "#ffffff")

    roots.reset_catalogue(obs_db, rid, new)

    assert obs_db.get(ObsRoot, rid).path == os.path.realpath(new)
    assert obs_db.get(ObsRoot, rid).name == "new"  # the default label followed the folder
    res = sc.scan_root(rid, obs_db, NEVER)
    assert (res.status, res.added, res.removed) == ("ok", 2, 0)
    assert not any(e.missing for e in obs_db.query(ObsEntry))
    assert [f.rel_path for f in obs_db.query(ObsFavorite)] == ["a.mp4"]
    assert [a.name for a in obs_db.query(ObsFolderAlias)] == ["Home"]
    assert obs_db.query(ObsFolderCover).one().cover_rel_path == "a.mp4"


# --- several roots ----------------------------------------------------------


def test_scanning_one_root_never_touches_another(obs_db, tmp_path):
    a, b = str(tmp_path / "a"), str(tmp_path / "b")
    _write(a, "2023/Japan/x.jpg")
    _write(a, "only_a.jpg")
    _write(b, "2023/Japan/x.jpg")
    _scan(a, obs_db, NEVER)
    _scan(b, obs_db, NEVER)
    rows_b = {k: (v.mtime, v.missing, v.size) for k, v in _rows(obs_db, b).items()}

    shutil.rmtree(os.path.join(a, "2023"))
    _write(a, "new_a.jpg")
    res = _scan(a, obs_db, NEVER)

    assert (res.added, res.removed) == (1, 1)
    assert {k: (v.mtime, v.missing, v.size) for k, v in _rows(obs_db, b).items()} == rows_b
    assert set(_rows(obs_db, a)) == {"only_a.jpg", "new_a.jpg"}
    assert _rows(obs_db, b)["2023/Japan/x.jpg"].missing is False
    assert obs_db.query(ObsEntry).count() == 3


def test_an_unavailable_root_does_not_disturb_the_other_roots(obs_db, tmp_path):
    a, b = str(tmp_path / "a"), str(tmp_path / "b")
    _write(a, "a.mp4")
    _write(b, "b.mp4")
    _scan(a, obs_db, NEVER)
    _scan(b, obs_db, NEVER)
    os.remove(os.path.join(a, "a.mp4"))  # a mounts empty; b is fine
    assert _scan(a, obs_db, NEVER).status == "unavailable"
    assert _scan(b, obs_db, NEVER).status == "ok"
    assert [e.missing for e in obs_db.query(ObsEntry)] == [False, False]


def test_reset_catalogue_of_one_root_leaves_the_other_and_all_user_data(obs_db, tmp_path):
    from app.models.observatory import ObsPeaks

    a, b = str(tmp_path / "a"), str(tmp_path / "b")
    _write(a, "x.mp4")
    _write(b, "x.mp4")
    _scan(a, obs_db, NEVER)
    _scan(b, obs_db, NEVER)
    ra, rb = _rid(obs_db, a), _rid(obs_db, b)
    for r in (ra, rb):
        obs_db.add(ObsPeaks(root_id=r, rel_path="x.mp4", buckets=b"x", failed=False))
        ud.set_favorite(obs_db, r, "x.mp4", True)
        ud.set_alias(obs_db, r, "", "Home")
        ud.set_cover(obs_db, r, "", "x.mp4", None)
        roots.record_scan(obs_db, r, "ok", ok=True)
    obs_db.commit()

    roots.reset_catalogue(obs_db, ra, str(tmp_path / "elsewhere"))

    assert [e.root_id for e in obs_db.query(ObsEntry)] == [rb]
    assert [p.root_id for p in obs_db.query(ObsPeaks)] == [rb]
    assert obs_db.get(ObsRoot, rb).last_scan_status == "ok"
    assert obs_db.get(ObsRoot, ra).last_scan_status is None
    assert obs_db.query(ObsFavorite).count() == 2
    assert obs_db.query(ObsFolderAlias).count() == 2
    assert obs_db.query(ObsFolderCover).count() == 2


def test_deleting_a_root_row_cascades_derived_rows_but_never_user_data(obs_db, tmp_path):
    """Not a feature yet (removing a root will decide this explicitly); the schema must not eat
    your data meanwhile."""
    a = str(tmp_path / "a")
    _write(a, "x.mp4")
    _scan(a, obs_db, NEVER)
    ra = _rid(obs_db, a)
    ud.set_favorite(obs_db, ra, "x.mp4", True)
    obs_db.delete(obs_db.get(ObsRoot, ra))
    obs_db.commit()
    assert obs_db.query(ObsEntry).count() == 0
    assert obs_db.query(ObsFavorite).count() == 1


@pytest.mark.parametrize(
    "other",
    ["same", "same/", "parent", "child", "alias"],
)
def test_overlapping_roots_are_refused(obs_db, tmp_path, other):
    base = tmp_path / "lib" / "photos"
    base.mkdir(parents=True)
    (base / "sub").mkdir()
    link = tmp_path / "alias"
    os.symlink(base, link)
    path = {
        "same": str(base),
        "same/": str(base) + "/",
        "parent": str(base.parent),
        "child": str(base / "sub"),
        "alias": str(link),
    }[other]
    roots.add_root(obs_db, str(base))

    with pytest.raises((roots.RootExists, roots.RootOverlaps)):
        roots.add_root(obs_db, path)

    assert [r.path for r in roots.list_roots(obs_db)] == [os.path.realpath(base)]


def test_a_sibling_with_a_shared_name_prefix_is_not_an_overlap(obs_db, tmp_path):
    (tmp_path / "photos").mkdir()
    (tmp_path / "photos2").mkdir()
    roots.add_root(obs_db, str(tmp_path / "photos"))
    other = roots.add_root(obs_db, str(tmp_path / "photos2"))
    assert [r.position for r in roots.list_roots(obs_db)] == [0, 1] and other.name == "photos2"


def test_reset_to_a_path_inside_another_root_is_refused(obs_db, tmp_path):
    (tmp_path / "a" / "deep").mkdir(parents=True)
    (tmp_path / "b").mkdir()
    roots.add_root(obs_db, str(tmp_path / "a"))
    rb = roots.add_root(obs_db, str(tmp_path / "b")).id
    with pytest.raises(roots.RootOverlaps):
        roots.reset_catalogue(obs_db, rb, str(tmp_path / "a" / "deep"))
    assert obs_db.get(ObsRoot, rb).path == os.path.realpath(tmp_path / "b")


def test_boot_fails_orphaned_observatory_scan_jobs(fs_db):
    from app.main import _reap_orphaned_jobs

    s = fs_db()
    s.add_all(
        [
            Job(type=JobType.OBSERVATORY_SCAN, status=JobStatus.PENDING),
            Job(type=JobType.OBSERVATORY_SCAN, status=JobStatus.RUNNING),
            Job(type=JobType.OBSERVATORY_SCAN, status=JobStatus.COMPLETED),
        ]
    )
    s.commit()
    s.close()

    _reap_orphaned_jobs()

    s = fs_db()
    states = sorted((j.status, j.error) for j in s.query(Job))
    s.close()
    assert states == [
        (JobStatus.CANCELLED, "Interrupted by container restart"),
        (JobStatus.CANCELLED, "Interrupted by container restart"),
        (JobStatus.COMPLETED, None),
    ]


# --- a library removed while its scan runs --------------------------------------------------


def test_a_scan_that_outlives_its_removal_leaves_nothing_behind(
    job_env, obs_db, tmp_path, monkeypatch
):
    from app.models.observatory import ObsFolderColor, ObsPeaks

    root = str(tmp_path / "r")
    _write(root, "a.mp4")
    rid = _rid(obs_db, root)
    ud.set_alias(obs_db, rid, "", "Home")
    obs_db.add(ObsFavorite(root_id=rid, rel_path="a.mp4"))
    obs_db.commit()
    jid = _new_job(job_env, rid)
    real_scan = scan_job.scan_root

    def scan_then_get_removed(root_id, db, should_cancel, on_progress=None, refresh=False):
        result = real_scan(root_id, db, should_cancel, on_progress, refresh=refresh)
        roots.remove_root(db, root_id, keep=True)  # the owner removes it mid-scan...
        db.add(  # ...and the scan's last batch still lands
            ObsEntry(
                root_id=root_id,
                rel_path="late.mp4",
                folder="",
                name="late.mp4",
                name_key="late.mp4",
                kind="video",
            )
        )
        db.add(ObsFolderColor(root_id=root_id, folder="", cover_rel_path="late.mp4", src_sig="1"))
        db.add(ObsPeaks(root_id=root_id, rel_path="late.mp3", failed=False))
        db.add(ObsFolderCover(root_id=root_id, folder="x", cover_rel_path="late.mp4"))
        db.commit()
        return result

    monkeypatch.setattr(scan_job, "scan_root", scan_then_get_removed)
    scan_job.run_scan_job(jid, rid, root)

    for model in (ObsEntry, ObsFolderColor, ObsPeaks, ObsFolderCover):
        assert obs_db.query(model).filter_by(root_id=rid).count() == 0, model
    row = obs_db.get(ObsRoot, rid)
    assert row.removed_at is not None
    assert row.last_scan_at is None and row.last_scan_status is None
    assert obs_db.query(ObsFavorite).filter_by(root_id=rid).count() == 1
    assert obs_db.query(ObsFolderAlias).filter_by(root_id=rid).count() == 1


def test_the_scan_stops_writing_once_its_library_is_flagged_removed(obs_db, tmp_path):
    root = str(tmp_path)
    for i in range(sc.BATCH_SIZE + 5):
        _write(root, f"f{i}.mp4")
    rid = _rid(obs_db, root)

    def cancel():
        if obs_db.query(ObsEntry).filter_by(root_id=rid).count() >= sc.BATCH_SIZE:
            roots.flag_removed(obs_db, rid)  # removed between the first and second batch
        return False

    res = sc.scan_root(rid, obs_db, cancel)
    assert res.cancelled
    assert obs_db.query(ObsEntry).filter_by(root_id=rid).count() == sc.BATCH_SIZE


def test_a_renamed_folder_leaves_no_trace_not_even_its_stars(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "Old/a.jpg")
    _write(root, "Old/deep/b.jpg")
    _write(root, "stay/c.jpg")
    _scan(root, obs_db, NEVER)
    rid = _rid(obs_db, root)
    ud.set_favorite(obs_db, rid, "Old/a.jpg", True)
    os.rename(os.path.join(root, "Old"), os.path.join(root, "New"))
    res = _scan(root, obs_db, NEVER)

    assert (res.added, res.removed) == (2, 2)
    assert set(_rows(obs_db)) == {"New/a.jpg", "New/deep/b.jpg", "stay/c.jpg"}
    assert obs_db.query(ObsFavorite).count() == 0  # the old name is not left in Favorites


def test_rows_flagged_missing_by_an_older_scan_are_cleared(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "a.jpg")
    _scan(root, obs_db, NEVER)
    obs_db.query(ObsEntry).update({"missing": True})
    obs_db.commit()
    os.remove(os.path.join(root, "a.jpg"))
    _write(root, "b.jpg")
    assert _scan(root, obs_db, NEVER).removed == 1
    assert set(_rows(obs_db)) == {"b.jpg"}


# --- the three dates --------------------------------------------------------


def _utc(*args) -> float:
    return datetime(*args, tzinfo=UTC).timestamp()


def test_an_audio_files_embedded_date_is_stored_as_its_taken_time(obs_db, tmp_path, audio_probes):
    root = str(tmp_path)
    a = _write(root, "talk.mp3")
    audio_probes[a] = audio_probe(tags={"date": "20190304"})
    _scan(root, obs_db, NEVER)
    assert _rows(obs_db)["talk.mp3"].taken_at == _utc(2019, 3, 4, 12)


def test_a_downloader_style_video_date_is_stored_as_its_taken_time(obs_db, tmp_path, probes):
    root = str(tmp_path)
    v = _write(root, "clip.webm")
    probes[v] = video_probe(tags={"DATE": "20190304"})
    _scan(root, obs_db, NEVER)
    assert _rows(obs_db)["clip.webm"].taken_at == _utc(2019, 3, 4, 12)


def test_a_file_with_no_embedded_date_has_no_taken_time(obs_db, tmp_path, probes, audio_probes):
    root = str(tmp_path)
    v = _write(root, "clip.mp4")
    a = _write(root, "talk.mp3")
    probes[v] = video_probe()
    audio_probes[a] = audio_probe()
    _scan(root, obs_db, NEVER)
    rows = _rows(obs_db)
    assert rows["clip.mp4"].taken_at is None and rows["talk.mp3"].taken_at is None


def test_a_rescan_stamps_rows_that_never_had_an_added_time(obs_db, tmp_path):
    root = str(tmp_path)
    _jpeg(root, "a.jpg")
    _jpeg(root, "b.jpg")
    _scan(root, obs_db, NEVER)
    kept = _rows(obs_db)["b.jpg"].added_at
    obs_db.query(ObsEntry).filter_by(rel_path="a.jpg").update({"added_at": None})
    obs_db.commit()

    before = time.time()
    _scan(root, obs_db, NEVER)  # nothing changed on disk

    rows = _rows(obs_db)
    assert rows["a.jpg"].added_at is not None and rows["a.jpg"].added_at >= before
    assert rows["b.jpg"].added_at == kept


# --- refresh data -----------------------------------------------------------


def _refresh(path, db, should_cancel=NEVER):
    return sc.scan_root(_rid(db, path), db, should_cancel, None, refresh=True)


def test_refresh_rereads_files_that_did_not_change(obs_db, tmp_path, probes):
    root = str(tmp_path)
    v = _write(root, "clip.webm")
    probes[v] = video_probe()
    _scan(root, obs_db, NEVER)
    assert _rows(obs_db)["clip.webm"].taken_at is None

    probes[v] = video_probe(tags={"DATE": "20190304"})  # a better reader, an unchanged file
    _scan(root, obs_db, NEVER)
    assert _rows(obs_db)["clip.webm"].taken_at is None  # a plain rescan skips it

    res = _refresh(root, obs_db)
    assert res.status == "ok" and res.updated == 1
    assert _rows(obs_db)["clip.webm"].taken_at == _utc(2019, 3, 4, 12)


def test_refresh_keeps_stars_names_covers_and_every_row(obs_db, tmp_path, probes):
    root = str(tmp_path)
    v = _write(root, "trips/clip.webm")
    _jpeg(root, "trips/pic.jpg")
    probes[v] = video_probe()
    _scan(root, obs_db, NEVER)
    rid = _rid(obs_db, root)
    ud.set_favorite(obs_db, rid, "trips/pic.jpg", True)
    ud.set_alias(obs_db, rid, "trips", "Holiday")
    ud.set_cover(obs_db, rid, "trips", "trips/pic.jpg", None)
    before = {k: (e.size, e.mtime, e.added_at, e.width, e.height) for k, e in _rows(obs_db).items()}

    res = _refresh(root, obs_db)

    assert (res.added, res.removed, res.favorites_removed, res.names_removed) == (0, 0, 0, 0)
    after = {k: (e.size, e.mtime, e.added_at, e.width, e.height) for k, e in _rows(obs_db).items()}
    assert after == before
    assert obs_db.query(ObsFavorite).count() == 1
    assert obs_db.query(ObsFolderAlias).count() == 1
    assert obs_db.query(ObsFolderCover).count() == 1


def test_a_failed_reprobe_during_refresh_keeps_the_known_date(obs_db, tmp_path, probes):
    root = str(tmp_path)
    v = _write(root, "clip.webm")
    probes[v] = video_probe(tags={"DATE": "20190304"})
    _scan(root, obs_db, NEVER)
    assert _rows(obs_db)["clip.webm"].taken_at == _utc(2019, 3, 4, 12)

    probes[v] = {}  # ffprobe fails this time
    _refresh(root, obs_db)

    assert _rows(obs_db)["clip.webm"].taken_at == _utc(2019, 3, 4, 12)


def test_a_cancelled_refresh_stops_without_touching_what_is_there(obs_db, tmp_path):
    root = str(tmp_path)
    _jpeg(root, "a.jpg")
    _scan(root, obs_db, NEVER)
    res = _refresh(root, obs_db, lambda: True)
    assert res.cancelled and obs_db.query(ObsEntry).count() == 1


def test_a_refresh_job_logs_what_it_is_and_completes(job_env, obs_db, tmp_path, probes):
    from app.models.job import JobLog

    root = str(tmp_path / "r")
    v = _write(root, "clip.webm")
    probes[v] = video_probe()
    rid = _rid(obs_db, root)
    scan_job.run_scan_job(_new_job(job_env, rid), rid, root)
    probes[v] = video_probe(tags={"DATE": "20190304"})

    jid = scan_job.create_scan_job(job_env(), rid, refresh=True)
    scan_job.run_scan_job(jid, rid, root, refresh=True)

    status, error, _ = _state(job_env, jid)
    assert status == JobStatus.COMPLETED and error is None
    obs_db.expire_all()
    assert _rows(obs_db)["clip.webm"].taken_at == _utc(2019, 3, 4, 12)
    s = job_env()
    try:
        messages = [m.message for m in s.query(JobLog).filter(JobLog.job_id == jid)]
    finally:
        s.close()
    assert any(m.startswith("Refreshing data") for m in messages)


def test_refresh_clears_a_date_the_new_reader_no_longer_finds(obs_db, tmp_path, probes):
    root = str(tmp_path)
    v = _write(root, "clip.webm")
    probes[v] = video_probe(tags={"DATE": "20190304"})
    _scan(root, obs_db, NEVER)
    assert _rows(obs_db)["clip.webm"].taken_at == _utc(2019, 3, 4, 12)

    probes[v] = video_probe()  # a good probe that finds no date this time
    _refresh(root, obs_db)

    assert _rows(obs_db)["clip.webm"].taken_at is None


def test_a_changed_file_that_lost_its_date_tag_loses_its_content_date(obs_db, tmp_path, probes):
    root = str(tmp_path)
    v = _write(root, "clip.webm")
    probes[v] = video_probe(tags={"DATE": "20190304"})
    _scan(root, obs_db, NEVER)

    probes[v] = video_probe()
    os.utime(v, (1_700_000_000, 1_700_000_000))  # the file changed on disk
    _scan(root, obs_db, NEVER)

    assert _rows(obs_db)["clip.webm"].taken_at is None


def test_files_found_by_the_scan_that_stamps_old_rows_sort_above_those_rows(obs_db, tmp_path):
    root = str(tmp_path)
    _jpeg(root, "old.jpg")
    _scan(root, obs_db, NEVER)
    obs_db.query(ObsEntry).filter_by(rel_path="old.jpg").update({"added_at": None})
    obs_db.commit()

    _jpeg(root, "new.jpg")  # obtained after the upgrade, found by the same scan
    _scan(root, obs_db, NEVER)

    rows = _rows(obs_db)
    assert rows["new.jpg"].added_at > rows["old.jpg"].added_at
