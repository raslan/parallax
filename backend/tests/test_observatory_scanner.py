"""Observatory scanner: the catalogue stays true to the root, and an unreachable root never
costs the catalogue a row. Tiny synthetic files in tmp dirs and a private obs database only."""

import asyncio
import os
import unicodedata

import pytest
from PIL import Image

from app.models.job import Job, JobStatus, JobType
from app.models.observatory import ObsEntry, ObsFavorite
from app.services import observatory_meta as meta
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


def _rows(db):
    return {e.rel_path: e for e in db.query(ObsEntry).all()}


def test_new_files_are_inserted_with_their_metadata(obs_db, tmp_path, probes, audio_probes):
    root = str(tmp_path)
    v = _write(root, "trips/clip.mp4")
    a = _write(root, "audio/talk.mp3")
    _jpeg(root, "trips/pic.jpg", size=(40, 20))
    _write(root, "notes.txt")
    probes[v] = video_probe(duration=12.5, width=1920, height=1080)
    audio_probes[a] = audio_probe(duration=61.0)

    res = sc.scan_root(root, obs_db, NEVER)

    assert (res.added, res.updated, res.missing, res.status) == (3, 0, 0, "ok")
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
    sc.scan_root(str(tmp_path), obs_db, NEVER)
    assert _rows(obs_db)["top.jpg"].folder == ""


def test_changed_mtime_updates_and_unchanged_is_not_reprobed(obs_db, tmp_path, probes):
    root = str(tmp_path)
    v = _write(root, "c.mp4")
    probes[v] = video_probe(duration=5.0)
    sc.scan_root(root, obs_db, NEVER)

    probes[v] = video_probe(duration=99.0)  # the file did not change, so this must not be read
    res = sc.scan_root(root, obs_db, NEVER)
    assert (res.added, res.updated) == (0, 0)
    assert _rows(obs_db)["c.mp4"].duration == 5.0

    os.utime(v, (1_000_000, 1_000_000))
    res = sc.scan_root(root, obs_db, NEVER)
    assert (res.added, res.updated) == (0, 1)
    row = _rows(obs_db)["c.mp4"]
    assert row.duration == 99.0 and row.mtime == 1_000_000


def test_deleted_file_is_flagged_missing_not_deleted_and_returns(obs_db, tmp_path):
    root = str(tmp_path)
    keep = _write(root, "keep.mp4")
    gone = _write(root, "gone.mp4")
    sc.scan_root(root, obs_db, NEVER)

    os.remove(gone)
    res = sc.scan_root(root, obs_db, NEVER)
    assert (res.added, res.updated, res.missing, res.status) == (0, 0, 1, "ok")
    rows = _rows(obs_db)
    assert rows["gone.mp4"].missing is True and rows["keep.mp4"].missing is False
    assert os.path.exists(keep)

    # Scanning again does not count it twice.
    assert sc.scan_root(root, obs_db, NEVER).missing == 0

    _write(root, "gone.mp4")
    res = sc.scan_root(root, obs_db, NEVER)
    assert res.updated == 1 and _rows(obs_db)["gone.mp4"].missing is False


def test_a_root_that_does_not_exist_is_unavailable_and_changes_nothing(obs_db, tmp_path):
    root = str(tmp_path / "nas")
    os.makedirs(root)
    _write(root, "a.mp4")
    sc.scan_root(root, obs_db, NEVER)
    before = {k: (v.missing, v.mtime) for k, v in _rows(obs_db).items()}

    os.remove(os.path.join(root, "a.mp4"))
    os.rmdir(root)
    res = sc.scan_root(root, obs_db, NEVER)

    assert res.status == "unavailable" and (res.added, res.updated, res.missing) == (0, 0, 0)
    assert {k: (v.missing, v.mtime) for k, v in _rows(obs_db).items()} == before


def test_a_root_that_is_a_file_or_unset_is_unavailable(obs_db, tmp_path):
    f = _write(str(tmp_path), "plain.txt")
    assert sc.scan_root(f, obs_db, NEVER).status == "unavailable"
    assert sc.scan_root("", obs_db, NEVER).status == "unavailable"


def test_an_empty_root_with_a_populated_catalogue_is_unavailable(obs_db, tmp_path):
    root = str(tmp_path / "mnt")
    os.makedirs(root)
    _write(root, "a.mp4")
    _write(root, "b/c.mp4")
    sc.scan_root(root, obs_db, NEVER)
    os.remove(os.path.join(root, "a.mp4"))
    os.remove(os.path.join(root, "b", "c.mp4"))
    os.rmdir(os.path.join(root, "b"))  # the drive is "mounted" but shows nothing

    res = sc.scan_root(root, obs_db, NEVER)

    assert res.status == "unavailable" and res.missing == 0
    assert [e.missing for e in obs_db.query(ObsEntry)] == [False, False]


def test_an_empty_root_with_an_empty_catalogue_is_just_ok(obs_db, tmp_path):
    res = sc.scan_root(str(tmp_path), obs_db, NEVER)
    assert (res.status, res.added, res.missing) == ("ok", 0, 0)


@pytest.mark.skipif(os.geteuid() == 0, reason="root ignores file permissions")
def test_an_unreadable_subfolder_does_not_flag_its_files_missing(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "open/a.mp4")
    _write(root, "locked/b.mp4")
    sc.scan_root(root, obs_db, NEVER)
    os.chmod(os.path.join(root, "locked"), 0)
    try:
        res = sc.scan_root(root, obs_db, NEVER)
    finally:
        os.chmod(os.path.join(root, "locked"), 0o755)
    assert res.status == "ok" and res.missing == 0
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

    sc.scan_root(root, obs_db, NEVER)

    assert set(_rows(obs_db)) == {"real.mp4"}


@pytest.mark.parametrize("orientation,expected", [(None, (40, 20)), (1, (40, 20)), (6, (20, 40))])
def test_exif_rotated_images_swap_width_and_height(obs_db, tmp_path, orientation, expected):
    _jpeg(str(tmp_path), "p.jpg", size=(40, 20), orientation=orientation)
    sc.scan_root(str(tmp_path), obs_db, NEVER)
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

    sc.scan_root(root, obs_db, NEVER)

    rows = _rows(obs_db)
    assert long_name in rows and rows[long_name].name == long_name.split("/")[1]
    assert nfc in rows and rows[nfc].folder == "café" and rows[nfc].name == "日本語 🎬.mp4"


def test_names_are_stored_nfc_like_user_data_keys(obs_db, tmp_path):
    nfd = unicodedata.normalize("NFD", "é.mp4")
    _write(str(tmp_path), nfd)
    sc.scan_root(str(tmp_path), obs_db, NEVER)
    assert list(_rows(obs_db)) == [ud.normalize_rel(nfd)] == [unicodedata.normalize("NFC", nfd)]


def test_a_name_that_cannot_be_a_key_is_skipped_not_fatal(obs_db, tmp_path):
    _write(str(tmp_path), "bad\\name.mp4")
    _write(str(tmp_path), "good.mp4")
    res = sc.scan_root(str(tmp_path), obs_db, NEVER)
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

    res = sc.scan_root(root, obs_db, NEVER)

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
    sc.scan_root(root, obs_db, NEVER)
    probes[v] = {}  # a transient ffprobe failure
    os.utime(v, (2_000_000, 2_000_000))
    sc.scan_root(root, obs_db, NEVER)
    row = _rows(obs_db)["c.mp4"]
    assert row.mtime == 2_000_000 and (row.duration, row.width) == (5.0, 100)


def test_favorites_and_user_data_survive_a_rescan(obs_db, tmp_path):
    root = str(tmp_path)
    _write(root, "a/x.mp4")
    sc.scan_root(root, obs_db, NEVER)
    ud.set_favorite(obs_db, "a/x.mp4", True)
    os.remove(os.path.join(root, "a", "x.mp4"))
    _write(root, "other.mp4")
    sc.scan_root(root, obs_db, NEVER)

    assert [f.rel_path for f in obs_db.query(ObsFavorite)] == ["a/x.mp4"]
    fav = ud.list_favorites(obs_db)[0]
    assert fav.missing is True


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

    res = sc.scan_root(root, obs_db, NEVER)
    assert res.added == 7000 and obs_db.query(ObsEntry).count() == 7000
    assert len(commits) >= 14  # one per batch

    # Cancel after the second batch.
    obs_db.query(ObsEntry).delete()
    obs_db.commit()

    def after_two_batches():
        return obs_db.query(ObsEntry).count() >= 1000

    res = sc.scan_root(root, obs_db, after_two_batches)
    assert res.cancelled is True
    n = obs_db.query(ObsEntry).count()
    assert 0 < n < 7000 and n % 500 == 0


def test_a_cancelled_scan_flags_nothing_missing(obs_db, tmp_path):
    root = str(tmp_path)
    gone = _write(root, "gone.mp4")
    _write(root, "here.mp4")
    sc.scan_root(root, obs_db, NEVER)
    os.remove(gone)
    res = sc.scan_root(root, obs_db, lambda: True)
    assert res.cancelled and res.missing == 0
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


def test_meta_get_set_round_trip(obs_db):
    assert meta.get_meta(obs_db, "root") is None
    meta.set_meta(obs_db, "root", "/a")
    meta.set_meta(obs_db, "root", "/b")
    assert meta.get_meta(obs_db, "root") == "/b"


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


def _new_job(factory):
    s = factory()
    job = Job(type=JobType.OBSERVATORY_SCAN, status=JobStatus.PENDING)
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
    jid = _new_job(job_env)

    scan_job.run_scan_job(jid, root)

    status, error, done = _state(job_env, jid)
    assert status == JobStatus.COMPLETED and error is None and done == 1
    assert meta.get_meta(obs_db, "root") == root
    stamp = meta.get_meta(obs_db, "last_scan_at")
    assert stamp and meta.get_meta(obs_db, "last_scan_status") == "ok"

    # The drive goes away: the job fails loudly, the catalogue and last scan stay.
    os.remove(os.path.join(root, "a.mp4"))
    os.rmdir(root)
    jid2 = _new_job(job_env)
    scan_job.run_scan_job(jid2, root)
    status, error, _ = _state(job_env, jid2)
    assert status == JobStatus.FAILED and "not available" in error.lower()
    assert meta.get_meta(obs_db, "last_scan_at") == stamp
    assert meta.get_meta(obs_db, "last_scan_status") == "unavailable"
    assert [e.missing for e in obs_db.query(ObsEntry)] == [False]


def test_scan_job_cancelled_before_it_starts_the_work(job_env, obs_db, tmp_path):
    from app.services.common import request_cancel

    root = str(tmp_path)
    _write(root, "a.mp4")
    jid = _new_job(job_env)
    request_cancel(jid)
    scan_job.run_scan_job(jid, root)
    assert _state(job_env, jid)[0] == JobStatus.CANCELLED
    assert meta.get_meta(obs_db, "last_scan_at") is None


def test_scan_job_crash_fails_the_row(job_env, obs_db, tmp_path, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("disk on fire")

    monkeypatch.setattr(scan_job, "scan_root", boom)
    jid = _new_job(job_env)
    scan_job.run_scan_job(jid, str(tmp_path))
    status, error, _ = _state(job_env, jid)
    assert status == JobStatus.FAILED and "disk on fire" in error


def test_a_second_enqueue_while_one_is_active_is_refused(fs_db, monkeypatch, tmp_path):
    queued = []

    async def fake_enqueue(job_id, fn, *args):
        queued.append((job_id, fn, args))

    import app.queue

    monkeypatch.setattr(app.queue, "enqueue", fake_enqueue)

    s = fs_db()
    first = asyncio.run(scan_job.enqueue_scan(s, str(tmp_path)))
    with pytest.raises(scan_job.ScanAlreadyActive):
        asyncio.run(scan_job.enqueue_scan(s, str(tmp_path)))
    assert len(queued) == 1 and queued[0][0] == first

    job = s.get(Job, first)
    job.status = JobStatus.COMPLETED
    s.commit()
    assert asyncio.run(scan_job.enqueue_scan(s, str(tmp_path))) != first
    s.close()
