"""Observatory catalogue and user-data routes. A private observatory database and tmp media
trees only; the scan queue is faked, so nothing here touches the real data directory."""

import shutil
import threading
import time

import pytest
from PIL import Image
from sqlalchemy import insert
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.models.job import Job, JobStatus, JobType
from app.models.observatory import (
    ObsEntry,
    ObsFavorite,
    ObsFolderAlias,
    ObsFolderCover,
    ObsRoot,
)
from app.observatory_db import get_obs_db
from app.services import observatory_catalogue as cat
from app.services import observatory_roots as roots
from app.services import observatory_scan_job as scan_job
from app.services import observatory_scanner as sc
from app.services.observatory_keys import name_key

NEVER = lambda: False  # noqa: E731


@pytest.fixture
def obs(client, obs_db, monkeypatch):
    """The signed-in client wired to the private observatory db; scans are queued into a list."""
    Session = sessionmaker(bind=obs_db.get_bind())

    def override():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_obs_db] = override
    queued = []

    loop_threads = []

    async def fake_enqueue(job_id, fn, *args):
        loop_threads.append(threading.get_ident())  # the enqueue runs on the event loop
        queued.append((job_id, fn, args))

    client.loop_threads = loop_threads

    from app import queue as job_queue

    monkeypatch.setattr(job_queue, "enqueue", fake_enqueue)
    client.queued = queued
    client.db = obs_db
    _clear_jobs(client)
    yield client
    _clear_jobs(client)


def _clear_jobs(client):
    from app.database import get_db

    s = next(app.dependency_overrides[get_db]())
    try:
        s.query(Job).filter(Job.type == JobType.OBSERVATORY_SCAN).delete()
        s.commit()
    finally:
        s.close()


def _finish_jobs(client):
    from app.database import get_db

    s = next(app.dependency_overrides[get_db]())
    try:
        s.query(Job).filter(Job.type == JobType.OBSERVATORY_SCAN).update(
            {Job.status: JobStatus.COMPLETED}
        )
        s.commit()
    finally:
        s.close()


def _ensure_root(obs_db, path="/seed-root"):
    """The first root (id 1 in a fresh database) when none exists yet."""
    if obs_db.query(ObsRoot).count() == 0:
        roots.add_root(obs_db, path)


def _row(rel, kind="image", size=1, mtime=0.0, taken_at=None, missing=False, root_id=1, **extra):
    folder, _, name = rel.rpartition("/")
    return dict(
        root_id=root_id,
        rel_path=rel,
        folder=folder,
        name=name,
        name_key=name_key(name),
        kind=kind,
        size=size,
        mtime=mtime,
        taken_at=taken_at,
        missing=missing,
        **extra,
    )


def _seed(obs_db, *rows):
    _ensure_root(obs_db)
    obs_db.execute(insert(ObsEntry), [r if isinstance(r, dict) else _row(r) for r in rows])
    obs_db.commit()


def _names(entries):
    return [e["name"] for e in entries]


# --- root ---------------------------------------------------------------------------------


def test_root_starts_empty(obs):
    r = obs.get("/api/observatory/root")
    assert r.status_code == 200
    assert r.json() == {
        "root": None,
        "lastScanAt": None,
        "lastScanStatus": None,
        "scanActive": False,
    }


def test_first_root_is_stored_and_scanned(obs, tmp_path):
    r = obs.put("/api/observatory/root", json={"path": str(tmp_path)})
    assert r.status_code == 200
    body = r.json()
    assert body["root"] == str(tmp_path.resolve())
    assert isinstance(body["jobId"], int)
    assert body["scanActive"] is True
    assert len(obs.queued) == 1 and obs.queued[0][0] == body["jobId"]
    assert obs.get("/api/observatory/root").json()["root"] == str(tmp_path.resolve())


def test_the_same_root_again_is_a_no_op(obs, tmp_path):
    obs.put("/api/observatory/root", json={"path": str(tmp_path)})
    _finish_jobs(obs)
    r = obs.put("/api/observatory/root", json={"path": str(tmp_path)})
    assert r.status_code == 200
    assert r.json().get("jobId") is None
    assert len(obs.queued) == 1


def test_a_new_root_needs_confirm_when_user_data_exists(obs, tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    a.mkdir()
    b.mkdir()
    obs.put("/api/observatory/root", json={"path": str(a)})
    _finish_jobs(obs)
    _seed(obs.db, "x.jpg")
    obs.put("/api/observatory/favorites", json={"path": "x.jpg", "on": True})

    r = obs.put("/api/observatory/root", json={"path": str(b)})
    assert r.status_code == 409
    assert "favorites" in r.json()["detail"] and "kept" in r.json()["detail"]
    assert r.json()["code"] == "needs_confirm"
    assert obs.get("/api/observatory/root").json()["root"] == str(a.resolve())
    assert obs.db.query(ObsEntry).count() == 1

    r = obs.put("/api/observatory/root", json={"path": str(b), "confirm": True})
    assert r.status_code == 200
    assert r.json()["root"] == str(b.resolve()) and r.json()["jobId"]
    obs.db.expire_all()
    assert obs.db.query(ObsEntry).count() == 0
    assert obs.db.query(ObsFavorite).count() == 1  # yours: kept
    assert len(obs.queued) == 2


def test_a_new_root_without_user_data_needs_no_confirm(obs, tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    a.mkdir()
    b.mkdir()
    obs.put("/api/observatory/root", json={"path": str(a)})
    _finish_jobs(obs)
    r = obs.put("/api/observatory/root", json={"path": str(b)})
    assert r.status_code == 200 and r.json()["root"] == str(b.resolve())


def test_a_new_root_while_a_scan_runs_is_refused(obs, tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    a.mkdir()
    b.mkdir()
    obs.put("/api/observatory/root", json={"path": str(a)})
    r = obs.put("/api/observatory/root", json={"path": str(b), "confirm": True})
    assert r.status_code == 409
    assert obs.get("/api/observatory/root").json()["root"] == str(a.resolve())


def test_an_unusable_root_is_a_400(obs, tmp_path):
    assert obs.put("/api/observatory/root", json={"path": "/"}).status_code == 400
    f = tmp_path / "file.txt"
    f.write_text("x")
    assert obs.put("/api/observatory/root", json={"path": str(f)}).status_code == 400
    assert obs.get("/api/observatory/root").json()["root"] is None


def test_root_reports_the_last_scan(obs, tmp_path):
    root = roots.add_root(obs.db, str(tmp_path))
    root.last_scan_at = "2026-01-02T03:04:05"
    root.last_scan_status = "ok"
    obs.db.commit()
    assert obs.get("/api/observatory/root").json() == {
        "root": str(tmp_path.resolve()),
        "lastScanAt": "2026-01-02T03:04:05",
        "lastScanStatus": "ok",
        "scanActive": False,
    }


# --- scan ---------------------------------------------------------------------------------


def test_scan_without_a_root_is_a_400(obs):
    r = obs.post("/api/observatory/scan")
    assert r.status_code == 400 and r.json()["detail"] == "No folder chosen yet"


def test_scan_queues_a_job_and_refuses_a_second(obs, tmp_path):
    roots.add_root(obs.db, str(tmp_path))
    r = obs.post("/api/observatory/scan")
    assert r.status_code == 200 and isinstance(r.json()["jobId"], int)
    assert len(obs.queued) == 1
    again = obs.post("/api/observatory/scan")
    assert again.status_code == 409
    assert "already" in again.json()["detail"].lower()
    assert again.json()["code"] == "scan_active"
    assert len(obs.queued) == 1


def test_scan_routes_keep_blocking_work_off_the_event_loop(obs, tmp_path, monkeypatch):
    seen = []
    import app.api.observatory as api

    for module, fn in ((cat, "change_root"), (api, "find_root"), (scan_job, "create_scan_job")):
        real = getattr(module, fn)

        def spy(*a, _real=real, **k):
            seen.append(threading.get_ident())
            return _real(*a, **k)

        monkeypatch.setattr(module, fn, spy)
    monkeypatch.setattr("app.api.observatory.create_scan_job", scan_job.create_scan_job)

    obs.put("/api/observatory/root", json={"path": str(tmp_path)})
    _finish_jobs(obs)
    obs.post("/api/observatory/scan")
    assert len(seen) >= 3 and len(obs.loop_threads) == 2
    assert not set(seen) & set(obs.loop_threads)


# --- folder view --------------------------------------------------------------------------


def _tree(obs):
    _seed(
        obs.db,
        _row("top.jpg", size=5, mtime=300.0),
        _row("trips/b.jpg", size=30, mtime=100.0, taken_at=500.0),
        _row("trips/a.mp4", kind="video", size=10, mtime=400.0),
        _row("trips/c.mp3", kind="audio", size=20, mtime=200.0),
        _row("trips/paris/p1.jpg", size=1),
        _row("trips/paris/old/o1.jpg", size=1),
        _row("trips/rome/r1.jpg", size=1),
        _row("trips/gone.jpg", size=7, missing=True),
        _row("Zed/z.jpg"),
    )


def test_root_view_lists_folders_and_entries(obs):
    _tree(obs)
    v = obs.get("/api/observatory/folder", params={"path": ""}).json()
    assert v["folder"] == {
        "relPath": "",
        "name": "Library",
        "alias": None,
        "cover": "trips/b.jpg",  # automatic: the newest photo or video anywhere inside the root
        "coverPicked": False,
        "color": None,  # nothing on disk here to take a colour from
        "counts": {"video": 0, "image": 1, "audio": 0, "folders": 2},
        "inside": {"video": 1, "image": 7, "audio": 1},
    }
    assert v["breadcrumbs"] == [{"relPath": "", "name": "Library"}]
    assert [f["relPath"] for f in v["subfolders"]] == ["trips", "Zed"]
    assert _names(v["entries"]) == ["top.jpg"]
    e = v["entries"][0]
    assert set(e) == {
        "relPath",
        "name",
        "kind",
        "size",
        "mtime",
        "width",
        "height",
        "duration",
        "orientation",
        "takenAt",
        "addedAt",
        "missing",
        "favorite",
        "liveClip",
        "liveChecked",
    }


def test_the_automatic_cover_is_the_newest_listed_photo_or_video_inside(obs):
    _seed(
        obs.db,
        _row("f/old.jpg", mtime=100.0),
        _row("f/new.mp4", kind="video", mtime=200.0),
        _row("f/taken.jpg", mtime=50.0, taken_at=900.0),
        _row("f/gone.jpg", mtime=999.0, missing=True),
        _row("f/clip.mov", kind="video", mtime=999.0) | {"live_of": "f/taken.jpg"},
        _row("f/talk.mp3", kind="audio", mtime=999.0),
        _row("f/sub/deep.jpg", mtime=10.0),
        _row("g/sub/deep.jpg", mtime=500.0),
    )
    v = obs.get("/api/observatory/folder", params={"path": "f"}).json()
    # Capture time (takenAt ?? mtime) beats a newer mtime; a missing file, a paired Live clip,
    # an audio file and a nested file are never picked straight into the folder's own list.
    assert v["folder"]["cover"] == "f/taken.jpg" and v["folder"]["coverPicked"] is False
    assert v["subfolders"][0]["cover"] == "f/sub/deep.jpg"
    # A folder whose own files are only subfolders still shows the newest file inside it.
    nested = obs.get("/api/observatory/folder", params={"path": "g"}).json()
    assert nested["folder"]["cover"] == "g/sub/deep.jpg"
    picked = obs.put("/api/observatory/covers", json={"folder": "f", "path": "f/old.jpg"}).json()
    assert picked["cover"] == "f/old.jpg" and picked["coverPicked"] is True  # the pick wins
    assert "latest" not in picked  # there is one `cover`, not a second guess for the card


def test_there_is_no_cover_without_a_photo_or_video(obs):
    _seed(obs.db, _row("only/talk.mp3", kind="audio"))
    v = obs.get("/api/observatory/folder", params={"path": "only"}).json()
    assert v["folder"]["cover"] is None


def test_subfolder_counts_are_direct_children(obs):
    _tree(obs)
    v = obs.get("/api/observatory/folder", params={"path": "trips"}).json()
    assert v["folder"]["counts"] == {"video": 1, "image": 2, "audio": 1, "folders": 2}
    by = {f["relPath"]: f for f in v["subfolders"]}
    assert by["trips/paris"]["counts"] == {"video": 0, "image": 1, "audio": 0, "folders": 1}
    assert by["trips/rome"]["name"] == "rome"
    assert [b["relPath"] for b in v["breadcrumbs"]] == ["", "trips"]


def test_folder_sort_keys(obs):
    _tree(obs)
    q = {"path": "trips"}
    assert _names(obs.get("/api/observatory/folder", params=q).json()["entries"]) == [
        "a.mp4",
        "b.jpg",
        "c.mp3",
        "gone.jpg",
    ]
    by_size = obs.get("/api/observatory/folder", params={**q, "sort": "size"}).json()
    assert _names(by_size["entries"]) == ["b.jpg", "c.mp3", "a.mp4", "gone.jpg"]
    # date = takenAt ?? mtime, newest first: b.jpg (taken 500), a (400), c (200), gone (0)
    by_date = obs.get("/api/observatory/folder", params={**q, "sort": "date"}).json()
    assert _names(by_date["entries"]) == ["b.jpg", "a.mp4", "c.mp3", "gone.jpg"]


def _sorted_names(obs, **params):
    r = obs.get("/api/observatory/folder", params={"path": "m", **params})
    assert r.status_code == 200
    return _names(r.json()["entries"])


def _media_folder(obs):
    _seed(
        obs.db,
        _row("m/a.mp3", "audio", size=8000, mtime=1, duration=10.0, added_at=300.0),
        _row("m/b.flac", "audio", size=8000, mtime=2, duration=20.0, added_at=100.0),
        _row("m/c.jpg", "image", size=1, mtime=150.0),  # never probed for length, no added time
        _row("m/d.mp4", "video", size=40000, mtime=4, duration=10.0, added_at=200.0),
    )


def test_folder_sort_by_extension_duration_bitrate_and_added(obs):
    _media_folder(obs)
    assert _sorted_names(obs, sort="extension") == ["b.flac", "c.jpg", "a.mp3", "d.mp4"]
    # Longest first by default; a tie falls back to the natural name; no length sorts last.
    assert _sorted_names(obs, sort="duration") == ["b.flac", "a.mp3", "d.mp4", "c.jpg"]
    # Bitrate is size over length (bits per second): d 32000, a 6400, b 3200, none last.
    assert _sorted_names(obs, sort="bitrate") == ["d.mp4", "a.mp3", "b.flac", "c.jpg"]
    # Added is when the scan first saw the file (newest first); an old row falls back to its
    # modified time: c.jpg (150) sits between d (200) and b (100).
    assert _sorted_names(obs, sort="added") == ["a.mp3", "d.mp4", "c.jpg", "b.flac"]


def test_folder_sort_direction_flips_and_keeps_missing_values_last(obs):
    _media_folder(obs)
    assert _sorted_names(obs) == ["a.mp3", "b.flac", "c.jpg", "d.mp4"]
    assert _sorted_names(obs, dir="desc") == ["d.mp4", "c.jpg", "b.flac", "a.mp3"]
    assert _sorted_names(obs, sort="size", dir="asc") == ["c.jpg", "a.mp3", "b.flac", "d.mp4"]
    assert _sorted_names(obs, sort="extension", dir="desc") == [
        "d.mp4",
        "a.mp3",
        "c.jpg",
        "b.flac",
    ]
    # A file with no length or bitrate stays last whichever way the sort runs.
    assert _sorted_names(obs, sort="duration", dir="asc") == ["a.mp3", "d.mp4", "b.flac", "c.jpg"]
    assert _sorted_names(obs, sort="bitrate", dir="asc") == ["b.flac", "a.mp3", "d.mp4", "c.jpg"]


def test_subfolders_are_always_a_to_z(obs):
    _seed(
        obs.db,
        _row("m/b/x.jpg", size=1),
        _row("m/a/x.jpg", size=40),
        _row("m/C/x.jpg", size=5),
        _row("m/a10/x.jpg", size=9),
        _row("m/a2/x.jpg", size=2),
    )

    def folders(**params):
        v = obs.get("/api/observatory/folder", params={"path": "m", **params}).json()
        return [f["name"] for f in v["subfolders"]]

    expected = ["a", "a2", "a10", "b", "C"]
    assert folders() == expected
    # No sort key or direction reorders folders; those apply to files only.
    for sort in ("name", "extension", "size", "duration", "bitrate", "date", "added", "modified"):
        for d in ("asc", "desc"):
            assert folders(sort=sort, dir=d) == expected


def test_a_folder_reports_what_is_inside_at_any_depth(obs):
    _seed(
        obs.db,
        "m/a/x.jpg",
        "m/a/deep/y.jpg",
        _row("m/a/deep/z.mp4", kind="video"),
        _row("m/b/s.mp3", kind="audio"),
    )
    v = obs.get("/api/observatory/folder", params={"path": "m"}).json()
    by = {f["name"]: f for f in v["subfolders"]}
    assert by["a"]["inside"] == {"video": 1, "image": 2, "audio": 0}
    assert by["a"]["counts"]["image"] == 1  # direct children only
    assert by["b"]["inside"] == {"video": 0, "image": 0, "audio": 1}
    assert v["folder"]["inside"] == {"video": 1, "image": 2, "audio": 1}


def test_folder_sort_rejects_an_unknown_key_or_direction(obs):
    _media_folder(obs)
    q = {"path": "m"}
    assert obs.get("/api/observatory/folder", params={**q, "sort": "colour"}).status_code == 422
    assert obs.get("/api/observatory/folder", params={**q, "dir": "sideways"}).status_code == 422


def test_folder_kind_filter_and_missing_flag(obs):
    _tree(obs)
    v = obs.get("/api/observatory/folder", params={"path": "trips", "kind": "image"}).json()
    assert _names(v["entries"]) == ["b.jpg", "gone.jpg"]
    assert [e["missing"] for e in v["entries"]] == [False, True]
    assert v["folder"]["counts"]["video"] == 1  # counts ignore the filter


def test_names_sort_naturally(obs):
    _seed(obs.db, "f/img10.jpg", "f/img2.jpg", "f/IMG1.jpg")
    v = obs.get("/api/observatory/folder", params={"path": "f"}).json()
    assert _names(v["entries"]) == ["IMG1.jpg", "img2.jpg", "img10.jpg"]


def test_folder_sort_is_case_sensitive_free_of_prefix_mixups(obs):
    # "Trips" and "trips" are different folders; a prefix lookup must not mix them.
    _seed(obs.db, "trips/a.jpg", "Trips/b.jpg", "trips2/c.jpg")
    v = obs.get("/api/observatory/folder", params={"path": "trips"}).json()
    assert v["subfolders"] == [] and _names(v["entries"]) == ["a.jpg"]


def test_unknown_folder_is_404(obs):
    _tree(obs)
    r = obs.get("/api/observatory/folder", params={"path": "nope"})
    assert r.status_code == 404
    assert r.json()["detail"] == "Folder not found"


def test_empty_catalogue_root_is_an_empty_view(obs):
    v = obs.get("/api/observatory/folder", params={"path": ""}).json()
    assert v["entries"] == [] and v["subfolders"] == []


@pytest.mark.parametrize("bad", ["../x", "a/../b", "a\\b", "a%00b", "a//b", "./a"])
def test_malformed_folder_paths_are_400(obs, bad):
    path = bad.replace("%00", "\x00")
    assert obs.get("/api/observatory/folder", params={"path": path}).status_code == 400


def test_a_trailing_slash_is_the_same_folder(obs):
    _tree(obs)
    v = obs.get("/api/observatory/folder", params={"path": "/trips/"}).json()
    assert v["folder"]["relPath"] == "trips"


def test_aliases_covers_and_favorites_show_in_the_view(obs):
    _tree(obs)
    obs.db.add_all(
        [
            ObsFolderAlias(root_id=1, folder="trips", name="Holidays"),
            ObsFolderAlias(root_id=1, folder="trips/rome", name="Roma"),
            ObsFolderCover(
                root_id=1, folder="trips", cover_rel_path="trips/b.jpg", color="#112233"
            ),
            ObsFavorite(root_id=1, rel_path="trips/b.jpg"),
            ObsFolderAlias(root_id=1, folder="", name="Ignored"),
        ]
    )
    obs.db.commit()
    v = obs.get("/api/observatory/folder", params={"path": "trips/rome"}).json()
    assert v["folder"]["alias"] == "Roma"
    assert [b["name"] for b in v["breadcrumbs"]] == ["Library", "Holidays", "Roma"]
    top = obs.get("/api/observatory/folder", params={"path": ""}).json()
    assert top["folder"]["alias"] is None and top["breadcrumbs"][0]["name"] == "Library"
    trips = next(f for f in top["subfolders"] if f["relPath"] == "trips")
    assert (trips["alias"], trips["cover"], trips["color"]) == (
        "Holidays",
        "trips/b.jpg",
        "#112233",
    )
    inside = obs.get("/api/observatory/folder", params={"path": "trips"}).json()
    assert [f["relPath"] for f in inside["subfolders"]] == ["trips/paris", "trips/rome"]
    assert next(e for e in inside["entries"] if e["name"] == "b.jpg")["favorite"] is True
    assert next(e for e in inside["entries"] if e["name"] == "a.mp4")["favorite"] is False


def test_subfolders_sort_by_alias_or_name(obs):
    _seed(obs.db, "alpha/a.jpg", "beta/b.jpg", "gamma/c.jpg")
    obs.db.add(ObsFolderAlias(root_id=1, folder="gamma", name="Aardvark"))
    obs.db.commit()
    v = obs.get("/api/observatory/folder", params={"path": ""}).json()
    assert [f["relPath"] for f in v["subfolders"]] == ["gamma", "alpha", "beta"]


def test_a_big_folder_is_fast_and_ordered(obs):
    rows = [_row(f"big/img{i}.jpg", size=i, mtime=float(i)) for i in range(7000)]
    _seed(obs.db, *rows)
    obs.db.add_all([ObsFavorite(root_id=1, rel_path=f"big/img{i}.jpg") for i in range(0, 7000, 7)])
    obs.db.commit()
    # CPU time of this process (the route runs on one of its threads): the work the request
    # takes, not the wait for a core while other test workers hold them all.
    start = time.process_time()
    r = obs.get("/api/observatory/folder", params={"path": "big"})
    elapsed = time.process_time() - start
    assert r.status_code == 200 and elapsed < 2
    entries = r.json()["entries"]
    assert len(entries) == 7000
    assert _names(entries)[:4] == ["img0.jpg", "img1.jpg", "img2.jpg", "img3.jpg"]
    assert entries[7]["favorite"] is True and entries[8]["favorite"] is False
    by_size = obs.get("/api/observatory/folder", params={"path": "big", "sort": "size"}).json()
    assert by_size["entries"][0]["name"] == "img6999.jpg"


# --- all files ----------------------------------------------------------------------------


def test_all_lists_every_photo_and_video_of_the_library(obs):
    _seed(
        obs.db,
        _row("a/x.jpg", "image", mtime=1.0),
        _row("a/b/y.mp4", "video", mtime=2.0, duration=10.0),
        _row("a/b/z.mp3", "audio", mtime=3.0),
        _row("a/b/clip.mov", "video", mtime=4.0) | {"live_of": "a/x.jpg"},
        _row("a/b/gone.jpg", "image", mtime=5.0, missing=True),
    )
    r = obs.get("/api/observatory/all", params={"sort": "modified"})
    assert r.status_code == 200
    got = r.json()
    # Audio and a paired Live Photo clip never appear; missing files do (dimmed by the UI).
    assert [e["relPath"] for e in got] == [
        "a/b/gone.jpg",
        "a/b/y.mp4",
        "a/x.jpg",
    ]
    e = got[0]
    assert set(e) == {
        "relPath",
        "name",
        "kind",
        "size",
        "mtime",
        "width",
        "height",
        "duration",
        "orientation",
        "takenAt",
        "addedAt",
        "missing",
        "favorite",
        "liveClip",
        "liveChecked",
        "folder",
        "folderName",
    }
    assert e["folder"] == "a/b"
    assert e["folderName"] == "b"


def test_all_kind_filter_and_alias_folder_name(obs):
    _tree(obs)  # the folder-view fixture: has a folder that can be given a display name
    aliased = obs.put(
        "/api/observatory/aliases", json={"folder": "trips", "name": "Journeys"}
    ).json()
    assert aliased["alias"] == "Journeys"
    only_videos = obs.get("/api/observatory/all", params={"kind": "video"}).json()
    assert {e["kind"] for e in only_videos} == {"video"}
    label = {e["relPath"]: e["folderName"] for e in obs.get("/api/observatory/all").json()}
    assert any(name == "Journeys" for rel, name in label.items() if rel.startswith("trips/"))
    assert label.get("top.jpg") == "Library"  # a file at the top of the library


def test_all_is_scoped_to_its_library(obs, tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    a.mkdir()
    b.mkdir()
    obs.put("/api/observatory/root", json={"path": str(a)})
    obs.post("/api/observatory/roots", json={"path": str(b)})
    _finish_jobs(obs)
    _seed(obs.db, _row("x.jpg", root_id=1), _row("y.jpg", root_id=2))
    r1 = obs.get("/api/observatory/all", params={"root": 1}).json()
    r2 = obs.get("/api/observatory/all", params={"root": 2}).json()
    assert [e["relPath"] for e in r1] == ["x.jpg"]
    assert [e["relPath"] for e in r2] == ["y.jpg"]  # never the other library's file
    assert obs.get("/api/observatory/all", params={"root": 99999}).status_code == 404


def test_all_keeps_the_top_folder_label_library(obs):
    _seed(obs.db, _row("top.jpg"))
    # A root alias is stored, but the top folder always shows as "Library" (as `/folder` does).
    stored = obs.put("/api/observatory/aliases", json={"folder": "", "name": "Mine"})
    assert stored.status_code == 200
    entry = obs.get("/api/observatory/all").json()[0]
    assert entry["folder"] == "" and entry["folderName"] == "Library"
    top = obs.get("/api/observatory/folder", params={"path": ""}).json()["folder"]
    assert top["name"] == "Library" and top["alias"] is None


def test_all_with_no_library_is_an_empty_list(obs):
    assert obs.get("/api/observatory/all").json() == []


# --- search -------------------------------------------------------------------------------


def test_search_groups_and_ranks(obs):
    _seed(
        obs.db,
        _row("a/xbeach.jpg"),  # substring
        _row("a/the beach.jpg"),  # word start
        _row("a/Beach day.jpg"),  # prefix (case-insensitive)
        _row("b/beach.mp4", kind="video"),
        _row("b/beach.mp3", kind="audio"),
        _row("b/other.jpg"),
        _row("beachfront/z.jpg"),
    )
    obs.db.add(ObsFolderAlias(root_id=1, folder="b", name="Sandy beach"))
    obs.db.commit()
    r = obs.get("/api/observatory/search", params={"q": "  BEACH "}).json()
    assert set(r) == {"folders", "video", "image", "audio"}
    assert _names(r["image"]) == ["Beach day.jpg", "the beach.jpg", "xbeach.jpg"]
    assert _names(r["video"]) == ["beach.mp4"] and _names(r["audio"]) == ["beach.mp3"]
    # folders match by name or alias: prefix (beachfront) before word start (Sandy beach)
    assert [f["relPath"] for f in r["folders"]] == ["beachfront", "b"]
    assert r["folders"][1]["alias"] == "Sandy beach"


def test_search_empty_query_is_empty(obs):
    _seed(obs.db, "a/x.jpg")
    for q in ("", "   "):
        assert obs.get("/api/observatory/search", params={"q": q}).json() == {
            "folders": [],
            "video": [],
            "image": [],
            "audio": [],
        }


def test_search_treats_wildcards_literally(obs):
    _seed(obs.db, "a/100%.jpg", "a/a_b.jpg", "a/axb.jpg", "a/plain.jpg")
    pct = obs.get("/api/observatory/search", params={"q": "%"}).json()
    assert _names(pct["image"]) == ["100%.jpg"]
    under = obs.get("/api/observatory/search", params={"q": "a_b"}).json()
    assert _names(under["image"]) == ["a_b.jpg"]
    assert obs.get("/api/observatory/search", params={"q": "\\"}).json()["image"] == []


def test_search_ignores_case_and_accents(obs):
    _seed(
        obs.db,
        "a/Café Noir.jpg",
        "a/ÉCOLE.jpg",
        "a/Äpfel.jpg",
        "a/Привет мир.jpg",
        "b/plain.jpg",
    )
    _seed_folders = ["Москва/x.jpg", "Ünï/y.jpg"]
    _seed(obs.db, *_seed_folders)
    obs.db.add(ObsFolderAlias(root_id=1, folder="b", name="Évasion"))
    obs.db.commit()

    def found(q):
        r = obs.get("/api/observatory/search", params={"q": q}).json()
        return _names(r["image"]), [f["relPath"] for f in r["folders"]]

    assert found("cafe")[0] == ["Café Noir.jpg"]
    assert found("CAFÉ")[0] == ["Café Noir.jpg"]
    assert found("ecole")[0] == ["ÉCOLE.jpg"] and found("école")[0] == ["ÉCOLE.jpg"]
    assert found("apfel")[0] == ["Äpfel.jpg"] and found("Äpf")[0] == ["Äpfel.jpg"]
    assert found("ПРИВЕТ")[0] == ["Привет мир.jpg"] and found("привет")[0] == ["Привет мир.jpg"]
    assert found("москва")[1] == ["Москва"] and found("МОСКВА")[1] == ["Москва"]
    assert found("uni")[1] == ["Ünï"]
    assert found("evasion")[1] == ["b"]  # by alias


def test_search_ranks_on_the_folded_key(obs):
    _seed(obs.db, "a/xéclair.jpg", "a/the Éclair.jpg", "a/Eclair rouge.jpg")
    r = obs.get("/api/observatory/search", params={"q": "ECLAIR"}).json()
    assert _names(r["image"]) == ["Eclair rouge.jpg", "the Éclair.jpg", "xéclair.jpg"]


def test_search_100_percent_and_underscore_names(obs):
    _seed(obs.db, "a/50%_off.jpg", "a/500 off.jpg", "a/5x_off.jpg")
    r = obs.get("/api/observatory/search", params={"q": "0%_"}).json()
    assert _names(r["image"]) == ["50%_off.jpg"]


def test_search_over_eleven_thousand_rows_is_fast(obs):
    _seed(obs.db, *[f"d{i % 40}/Fichier été {i}.jpg" for i in range(11000)])
    start = time.perf_counter()
    r = obs.get("/api/observatory/search", params={"q": "ETE 10"}).json()
    assert time.perf_counter() - start < 0.5
    assert len(r["image"]) == 200


def test_a_scan_writes_the_name_key(obs, tmp_path):
    Image.new("RGB", (4, 4)).save(tmp_path / "Été.jpg")
    rid = roots.add_root(obs.db, str(tmp_path)).id
    sc.scan_root(rid, obs.db, NEVER)
    hit = obs.get("/api/observatory/search", params={"q": "ete"}).json()
    assert _names(hit["image"]) == ["Été.jpg"]


def test_search_caps_each_group(obs):
    _seed(obs.db, *[f"many/pic{i:04d}.jpg" for i in range(250)])
    r = obs.get("/api/observatory/search", params={"q": "pic"}).json()
    assert len(r["image"]) == 200 and r["image"][0]["name"] == "pic0000.jpg"


def test_search_carries_favorite_and_missing(obs):
    _seed(obs.db, _row("a/gone.jpg", missing=True))
    obs.db.add(ObsFavorite(root_id=1, rel_path="a/gone.jpg"))
    obs.db.commit()
    e = obs.get("/api/observatory/search", params={"q": "gone"}).json()["image"][0]
    assert e["missing"] is True and e["favorite"] is True


# --- favorites ----------------------------------------------------------------------------


def test_favorite_round_trip(obs):
    _seed(obs.db, "a/x.jpg", _row("a/v.mp4", kind="video"))
    assert obs.get("/api/observatory/favorites").json() == []
    r = obs.put("/api/observatory/favorites", json={"path": "a/x.jpg", "on": True})
    assert r.status_code == 200 and r.json() == {"relPath": "a/x.jpg", "favorite": True}
    obs.put("/api/observatory/favorites", json={"path": "a/v.mp4", "on": True})
    favs = obs.get("/api/observatory/favorites").json()
    assert {e["relPath"] for e in favs} == {"a/x.jpg", "a/v.mp4"}
    assert all(e["favorite"] is True for e in favs)
    only = obs.get("/api/observatory/favorites", params={"kind": "video"}).json()
    assert [e["relPath"] for e in only] == ["a/v.mp4"]
    obs.put("/api/observatory/favorites", json={"path": "a/x.jpg", "on": False})
    assert [e["relPath"] for e in obs.get("/api/observatory/favorites").json()] == ["a/v.mp4"]


def test_unstarring_twice_is_fine_and_unknown_file_cannot_be_starred(obs):
    _seed(obs.db, "a/x.jpg")
    off = obs.put("/api/observatory/favorites", json={"path": "a/x.jpg", "on": False})
    assert off.status_code == 200
    nope = obs.put("/api/observatory/favorites", json={"path": "a/nope.jpg", "on": True})
    assert nope.status_code == 404 and nope.json()["detail"] == "File not found"
    assert (
        obs.put("/api/observatory/favorites", json={"path": "../x", "on": True}).status_code == 400
    )
    assert obs.put("/api/observatory/favorites", json={"path": "", "on": True}).status_code == 400


def test_a_favorite_without_an_entry_comes_back_missing(obs):
    _ensure_root(obs.db)
    obs.db.add(ObsFavorite(root_id=1, rel_path="old/trip/clip.mp4"))
    obs.db.commit()
    favs = obs.get("/api/observatory/favorites").json()
    assert len(favs) == 1
    e = favs[0]
    assert (e["relPath"], e["name"], e["missing"], e["favorite"]) == (
        "old/trip/clip.mp4",
        "clip.mp4",
        True,
        True,
    )
    assert e["kind"] == "video" and e["size"] == 0 and e["width"] is None
    assert obs.get("/api/observatory/favorites", params={"kind": "image"}).json() == []


def test_favorite_folders_come_in_one_request(obs):
    _tree(obs)
    obs.db.add(ObsFolderAlias(root_id=1, folder="trips", name="Holidays"))
    obs.db.add_all(
        [ObsFavorite(root_id=1, rel_path="trips/b.jpg"), ObsFavorite(root_id=1, rel_path="top.jpg")]
    )
    obs.db.add(ObsFavorite(root_id=1, rel_path="vanished/dir/x.jpg"))
    obs.db.commit()
    r = obs.get("/api/observatory/favorites/folders")
    assert r.status_code == 200
    by = {f["relPath"]: f for f in r.json()}
    assert set(by) == {"", "trips", "vanished/dir"}
    assert by["trips"]["alias"] == "Holidays" and by["trips"]["counts"]["image"] == 2
    assert by["trips"]["cover"] == "trips/b.jpg"  # its newest file, for the card thumbnail
    assert by["vanished/dir"]["name"] == "dir" and by["vanished/dir"]["counts"]["image"] == 0


def test_favorite_folders_use_a_constant_number_of_queries(obs):
    from sqlalchemy import event

    _seed(obs.db, *[f"f{i}/p.jpg" for i in range(50)])
    obs.db.add_all([ObsFavorite(root_id=1, rel_path=f"f{i}/p.jpg") for i in range(50)])
    obs.db.commit()
    engine = obs.db.get_bind()
    count = []

    def tick(*args):
        count.append(1)

    event.listen(engine, "before_cursor_execute", tick)
    try:
        r = obs.get("/api/observatory/favorites/folders")
    finally:
        event.remove(engine, "before_cursor_execute", tick)
    assert len(r.json()) == 50
    assert len(count) <= 8  # constant: the auto covers and their colours are two more queries


def test_stars_names_and_covers_of_a_gone_folder_go_on_a_rescan(obs, tmp_path):
    root = tmp_path / "media"
    (root / "sub").mkdir(parents=True)
    Image.new("RGB", (8, 8)).save(root / "sub" / "p.jpg")
    Image.new("RGB", (8, 8)).save(root / "keep.jpg")  # an empty scan would count as unavailable
    rid = roots.add_root(obs.db, str(root)).id
    sc.scan_root(rid, obs.db, NEVER)
    obs.put("/api/observatory/favorites", json={"path": "sub/p.jpg", "on": True})
    obs.put("/api/observatory/aliases", json={"folder": "sub", "name": "Mine"})
    obs.put("/api/observatory/covers", json={"folder": "sub", "path": "sub/p.jpg"})

    sc.scan_root(rid, obs.db, NEVER)
    shutil.rmtree(root / "sub")
    sc.scan_root(rid, obs.db, NEVER)  # the folder is gone; its star, name and cover go too

    assert obs.get("/api/observatory/favorites").json() == []
    assert obs.get("/api/observatory/folder", params={"path": "sub"}).status_code == 404
    assert obs.db.query(ObsFolderAlias).count() == 0
    assert obs.db.query(ObsFolderCover).count() == 0


# --- aliases ------------------------------------------------------------------------------


def test_alias_set_and_clear(obs):
    _tree(obs)
    r = obs.put("/api/observatory/aliases", json={"folder": "trips", "name": "  Holidays  "})
    assert r.status_code == 200
    assert r.json()["alias"] == "Holidays" and r.json()["relPath"] == "trips"
    assert r.json()["counts"]["image"] == 2
    cleared = obs.put("/api/observatory/aliases", json={"folder": "trips", "name": None})
    assert cleared.json()["alias"] is None
    blank = obs.put("/api/observatory/aliases", json={"folder": "trips", "name": "   "})
    assert blank.json()["alias"] is None
    assert obs.db.query(ObsFolderAlias).count() == 0


def test_alias_validation(obs):
    _tree(obs)
    assert (
        obs.put("/api/observatory/aliases", json={"folder": "nope", "name": "x"}).status_code == 404
    )
    assert (
        obs.put("/api/observatory/aliases", json={"folder": "../x", "name": "x"}).status_code == 400
    )
    long = "x" * 121
    assert (
        obs.put("/api/observatory/aliases", json={"folder": "trips", "name": long}).status_code
        == 422
    )


# --- covers -------------------------------------------------------------------------------


def test_cover_set_and_clear(obs):
    _tree(obs)
    r = obs.put("/api/observatory/covers", json={"folder": "trips", "path": "trips/paris/p1.jpg"})
    assert r.status_code == 200
    assert r.json()["cover"] == "trips/paris/p1.jpg" and r.json()["color"] is None
    video = obs.put("/api/observatory/covers", json={"folder": "trips", "path": "trips/a.mp4"})
    assert video.json()["cover"] == "trips/a.mp4"
    cleared = obs.put("/api/observatory/covers", json={"folder": "trips", "path": None})
    assert cleared.json()["cover"] == "trips/b.jpg"  # back to automatic: the first photo
    assert obs.db.query(ObsFolderCover).count() == 0


@pytest.mark.parametrize(
    ("folder", "path", "status"),
    [
        ("trips", "trips/c.mp3", 400),  # audio cannot be a cover
        ("trips", "trips/gone.jpg", 400),  # missing
        ("trips", "top.jpg", 400),  # outside the folder
        ("trips", "tripsy/x.jpg", 400),  # sibling prefix
        ("trips", "trips/nope.jpg", 404),  # not in the catalogue
        ("nope", "top.jpg", 404),  # unknown folder
        ("trips", "../x", 400),
    ],
)
def test_cover_validation(obs, folder, path, status):
    _tree(obs)
    _seed(obs.db, "tripsy/x.jpg")
    r = obs.put("/api/observatory/covers", json={"folder": folder, "path": path})
    assert r.status_code == status
    assert obs.db.query(ObsFolderCover).count() == 0


def test_clearing_a_cover_keeps_the_alias(obs):
    _tree(obs)
    obs.put("/api/observatory/aliases", json={"folder": "trips", "name": "Holidays"})
    obs.put("/api/observatory/covers", json={"folder": "trips", "path": "trips/b.jpg"})
    r = obs.put("/api/observatory/covers", json={"folder": "trips", "path": None})
    assert r.json()["alias"] == "Holidays"


# --- several roots ------------------------------------------------------------------------


@pytest.fixture
def two(obs, tmp_path):
    """Two real folders added as roots 1 and 2, with the same relative path in both."""
    a, b = tmp_path / "a", tmp_path / "b"
    a.mkdir()
    b.mkdir()
    r1 = obs.put("/api/observatory/root", json={"path": str(a)}).json()
    r2 = obs.post("/api/observatory/roots", json={"path": str(b), "name": "Bee"}).json()
    _finish_jobs(obs)
    _seed(obs.db, "2023/Japan/x.jpg", _row("2023/Japan/x.jpg", root_id=2), "only_a.jpg")
    obs.paths = (a, b)
    assert (r1["root"], r2["id"]) == (str(a.resolve()), 2)
    return obs


def test_roots_start_empty(obs):
    assert obs.get("/api/observatory/roots").json() == []


def test_roots_lists_every_folder_in_order(two):
    a, b = two.paths
    roots_ = two.get("/api/observatory/roots").json()
    assert roots_ == [
        {
            "id": 1,
            "path": str(a.resolve()),
            "name": "a",
            "position": 0,
            "lastScanAt": None,
            "lastScanStatus": None,
            "scanActive": False,
            "audioStart": None,
            "fileCount": 2,
            "favorites": 0,
            "names": 0,
        },
        {
            "id": 2,
            "path": str(b.resolve()),
            "name": "Bee",
            "position": 1,
            "lastScanAt": None,
            "lastScanStatus": None,
            "scanActive": False,
            "audioStart": None,
            "fileCount": 1,
            "favorites": 0,
            "names": 0,
        },
    ]


def test_adding_a_root_scans_it_and_reports_the_job(obs, tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    a.mkdir()
    b.mkdir()
    obs.put("/api/observatory/root", json={"path": str(a)})
    _finish_jobs(obs)
    r = obs.post("/api/observatory/roots", json={"path": str(b)})
    assert r.status_code == 200
    body = r.json()
    assert body["id"] == 2 and body["name"] == "b" and body["scanActive"] is True
    assert isinstance(body["jobId"], int)
    assert obs.queued[-1][0] == body["jobId"] and obs.queued[-1][2] == (
        body["jobId"],
        2,
        str(b.resolve()),
    )
    # the singular /root still describes the first folder only
    assert obs.get("/api/observatory/root").json()["root"] == str(a.resolve())
    assert obs.get("/api/observatory/root").json()["scanActive"] is False


def test_an_unusable_new_root_is_a_400(obs, tmp_path):
    f = tmp_path / "file.txt"
    f.write_text("x")
    assert obs.post("/api/observatory/roots", json={"path": str(f)}).status_code == 400
    assert obs.post("/api/observatory/roots", json={"path": "/"}).status_code == 400
    assert obs.get("/api/observatory/roots").json() == []


def test_overlapping_roots_are_refused_in_plain_english(two, tmp_path):
    a, b = two.paths
    (a / "inner").mkdir()
    link = tmp_path / "alias"
    link.symlink_to(a)
    attempts = {
        "equal": str(a),
        "trailing slash": str(a) + "/",
        "child": str(a / "inner"),
        "parent": str(tmp_path),
        "symlink alias": str(link),
    }
    for label, path in attempts.items():
        r = two.post("/api/observatory/roots", json={"path": path})
        assert r.status_code == 409, label
        assert r.json()["code"] in ("root_exists", "root_overlaps"), label
        assert "folder" in r.json()["detail"].lower(), label
    assert len(two.get("/api/observatory/roots").json()) == 2


def test_put_root_refuses_a_folder_that_overlaps_another_root(two):
    a, b = two.paths
    (a / "inner").mkdir()
    r = two.put("/api/observatory/root", json={"path": str(b / ".."), "confirm": True})
    assert r.status_code == 409 and r.json()["code"] == "root_overlaps"
    assert two.get("/api/observatory/roots").json()[0]["path"] == str(a.resolve())


def test_omitting_root_means_the_first_folder(two):
    base = two.get("/api/observatory/folder", params={"path": ""}).json()
    first = two.get("/api/observatory/folder", params={"path": "", "root": 1}).json()
    assert base == first
    assert _names(base["entries"]) == ["only_a.jpg"]
    second = two.get("/api/observatory/folder", params={"path": "", "root": 2}).json()
    assert second["entries"] == [] and [f["relPath"] for f in second["subfolders"]] == ["2023"]


def test_two_roots_keep_their_catalogues_favorites_names_and_covers_apart(two):
    star = {"path": "2023/Japan/x.jpg", "on": True}
    assert two.put("/api/observatory/favorites", json={**star, "root": 1}).status_code == 200
    two.put("/api/observatory/aliases", json={"folder": "2023/Japan", "name": "Trip", "root": 1})
    two.put(
        "/api/observatory/covers",
        json={"folder": "2023/Japan", "path": "2023/Japan/x.jpg", "root": 1},
    )

    def view(root):
        return two.get(
            "/api/observatory/folder", params={"path": "2023/Japan", "root": root}
        ).json()

    one, other = view(1), view(2)
    assert one["entries"][0]["favorite"] is True and other["entries"][0]["favorite"] is False
    assert one["folder"]["alias"] == "Trip" and other["folder"]["alias"] is None
    assert one["folder"]["cover"] == "2023/Japan/x.jpg"
    assert two.db.query(ObsFolderCover).filter_by(root_id=2).count() == 0
    fav = two.get("/api/observatory/favorites", params={"root": 1}).json()
    assert [e["relPath"] for e in fav] == ["2023/Japan/x.jpg"]
    assert two.get("/api/observatory/favorites", params={"root": 2}).json() == []
    assert two.get("/api/observatory/favorites/folders", params={"root": 2}).json() == []
    assert len(two.get("/api/observatory/favorites/folders").json()) == 1  # default root = 1
    hit = two.get("/api/observatory/search", params={"q": "only", "root": 2}).json()
    assert hit["image"] == []
    assert _names(two.get("/api/observatory/search", params={"q": "only"}).json()["image"]) == [
        "only_a.jpg"
    ]
    # Starring in root 2 does not need or touch root 1's star.
    two.put("/api/observatory/favorites", json={**star, "root": 2})
    two.put("/api/observatory/favorites", json={**star, "on": False, "root": 1})
    assert two.get("/api/observatory/favorites", params={"root": 1}).json() == []
    assert len(two.get("/api/observatory/favorites", params={"root": 2}).json()) == 1


def test_a_favorite_cannot_be_starred_in_a_root_that_lacks_the_file(two):
    r = two.put("/api/observatory/favorites", json={"path": "only_a.jpg", "on": True, "root": 2})
    assert r.status_code == 404 and r.json()["detail"] == "File not found"


def test_an_unknown_root_is_a_404_everywhere(two):
    for method, path, kw in [
        ("GET", "/api/observatory/folder", {"params": {"root": 99}}),
        ("GET", "/api/observatory/search", {"params": {"q": "x", "root": 99}}),
        ("GET", "/api/observatory/favorites", {"params": {"root": 99}}),
        ("GET", "/api/observatory/favorites/folders", {"params": {"root": 99}}),
        ("POST", "/api/observatory/scan", {"params": {"root": 99}}),
        ("PUT", "/api/observatory/favorites", {"json": {"path": "a.jpg", "on": True, "root": 99}}),
        ("PUT", "/api/observatory/aliases", {"json": {"folder": "", "name": "x", "root": 99}}),
        ("PUT", "/api/observatory/covers", {"json": {"folder": "", "path": None, "root": 99}}),
    ]:
        r = two.request(method, path, **kw)
        assert r.status_code == 404 and r.json()["detail"] == "Unknown folder", path
    assert two.db.query(ObsFavorite).count() == 0


def test_scan_guard_is_per_root(two, tmp_path):
    assert two.post("/api/observatory/scan", params={"root": 1}).status_code == 200
    again = two.post("/api/observatory/scan", params={"root": 1})
    assert again.status_code == 409 and again.json()["code"] == "scan_active"
    default = two.post("/api/observatory/scan")  # no root = the first, which is scanning
    assert default.status_code == 409
    other = two.post("/api/observatory/scan", params={"root": 2})
    assert other.status_code == 200
    states = {r["id"]: r["scanActive"] for r in two.get("/api/observatory/roots").json()}
    assert states == {1: True, 2: True}
    assert two.get("/api/observatory/root").json()["scanActive"] is True


def test_a_scan_of_one_root_does_not_block_changing_another(two, tmp_path):
    c = tmp_path / "c"
    c.mkdir()
    assert two.post("/api/observatory/scan", params={"root": 2}).status_code == 200
    r = two.put("/api/observatory/root", json={"path": str(c), "confirm": True})
    assert r.status_code == 200 and r.json()["root"] == str(c.resolve())
    roots_ = two.get("/api/observatory/roots").json()
    assert [x["path"] for x in roots_][0] == str(c.resolve()) and roots_[1]["id"] == 2


def test_put_root_replaces_only_the_first_root(two, tmp_path):
    c = tmp_path / "c"
    c.mkdir()
    two.put("/api/observatory/favorites", json={"path": "only_a.jpg", "on": True, "root": 1})
    two.put("/api/observatory/favorites", json={"path": "2023/Japan/x.jpg", "on": True, "root": 2})
    r = two.put("/api/observatory/root", json={"path": str(c)})
    assert r.status_code == 409 and r.json()["code"] == "needs_confirm"
    r = two.put("/api/observatory/root", json={"path": str(c), "confirm": True})
    assert r.status_code == 200 and r.json()["jobId"]
    two.db.expire_all()
    assert {e.root_id for e in two.db.query(ObsEntry)} == {2}  # root 1's index was reset
    assert two.db.query(ObsEntry).count() == 1  # root 2's own row is intact
    assert two.db.query(ObsFavorite).count() == 2  # yours: all kept
    assert two.get("/api/observatory/root").json()["root"] == str(c.resolve())
    assert two.get("/api/observatory/roots").json()[1]["path"] == str(two.paths[1].resolve())


def test_writes_with_no_root_are_refused_and_store_nothing(obs):
    for path, body in [
        ("/api/observatory/favorites", {"path": "a.jpg", "on": False}),
        ("/api/observatory/aliases", {"folder": "", "name": "x"}),
        ("/api/observatory/covers", {"folder": "", "path": None}),
    ]:
        r = obs.put(path, json=body)
        assert r.status_code == 400 and r.json()["detail"] == "No folder chosen yet", path
    assert obs.db.query(ObsFavorite).count() == obs.db.query(ObsFolderAlias).count() == 0


def test_an_overlap_is_answered_before_a_confirmation(two):
    a, b = two.paths
    two.put("/api/observatory/favorites", json={"path": "only_a.jpg", "on": True, "root": 1})
    r = two.put("/api/observatory/root", json={"path": str(b / "..")})  # no confirm, overlaps b
    assert r.status_code == 409 and r.json()["code"] == "root_overlaps"


def test_put_root_confirm_looks_only_at_the_first_roots_user_data(two, tmp_path):
    c = tmp_path / "c"
    c.mkdir()
    two.put("/api/observatory/favorites", json={"path": "2023/Japan/x.jpg", "on": True, "root": 2})
    r = two.put("/api/observatory/root", json={"path": str(c)})  # root 1 has none of yours
    assert r.status_code == 200


# --- init -------------------------------------------------------------------------------


def test_every_route_needs_signing_in(anon_client):
    for method, path in [
        ("GET", "/api/observatory/root"),
        ("GET", "/api/observatory/roots"),
        ("POST", "/api/observatory/roots"),
        ("GET", "/api/observatory/folder"),
        ("GET", "/api/observatory/search"),
        ("GET", "/api/observatory/favorites"),
        ("PUT", "/api/observatory/aliases"),
        ("GET", "/api/observatory/roots?removed=true"),
        ("DELETE", "/api/observatory/roots"),
        ("DELETE", "/api/observatory/roots/1"),
        ("POST", "/api/observatory/roots/1/restore"),
        ("DELETE", "/api/observatory/roots/1/data"),
        ("PATCH", "/api/observatory/roots/1"),
        ("POST", "/api/observatory/cache/clear"),
    ]:
        assert anon_client.request(method, path).status_code == 401


# --- library lifecycle -------------------------------------------------------------------


@pytest.fixture
def libs(obs, tmp_path, monkeypatch):
    """Two libraries added through the API (scans queued, not run) plus a cache probe."""
    from app.services import observatory_files as of

    monkeypatch.setattr(of, "THUMB_DIR", str(tmp_path / "thumbs"))
    monkeypatch.setattr(of, "AUDIO_DIR", str(tmp_path / "audio"))
    obs.folders = []
    for name in ("one", "two"):
        folder = tmp_path / name
        folder.mkdir()
        obs.folders.append(folder)
        assert obs.post("/api/observatory/roots", json={"path": str(folder)}).status_code == 200
    _finish_jobs(obs)
    return obs


def _cache_file(root_id):
    from app.services import observatory_cache as oc

    path = f"{oc.thumb_dir(root_id)}/{'a' * 40}.webp"
    import os

    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, "wb").close()
    return path


def test_a_removed_library_is_404_and_lists_with_its_counts(libs):
    _seed(libs.db, "x.jpg")
    libs.put("/api/observatory/favorites", json={"path": "x.jpg", "on": True, "root": 1})
    r = libs.delete("/api/observatory/roots/1?keep=true")
    assert r.status_code == 204
    assert libs.get("/api/observatory/folder", params={"root": 1}).status_code == 404
    assert [x["id"] for x in libs.get("/api/observatory/roots").json()] == [2]
    removed = libs.get("/api/observatory/roots?removed=true").json()
    assert removed == [
        {
            "id": 1,
            "path": str(libs.folders[0].resolve()),
            "name": "one",
            "favorites": 1,
            "names": 0,
        }
    ]


def test_removing_a_library_deletes_its_cache_and_leaves_the_folder(libs):
    import os

    mine, other = _cache_file(1), _cache_file(2)
    libs.delete("/api/observatory/roots/1?keep=false")
    assert not os.path.exists(mine) and os.path.exists(other)
    assert libs.folders[0].exists()
    assert libs.get("/api/observatory/roots?removed=true").json() == []


def test_removing_an_unknown_library_is_404(libs):
    assert libs.delete("/api/observatory/roots/99?keep=true").status_code == 404


def test_removing_cancels_the_librarys_pending_scan(obs, tmp_path):
    folder = tmp_path / "pending"
    folder.mkdir()
    job_id = obs.post("/api/observatory/roots", json={"path": str(folder)}).json()["jobId"]
    assert obs.delete("/api/observatory/roots/1?keep=true").status_code == 204
    from app.database import get_db

    s = next(app.dependency_overrides[get_db]())
    try:
        assert s.get(Job, job_id).status == JobStatus.CANCELLED
    finally:
        s.close()


def test_removing_the_only_library_leaves_the_first_run_shape(obs, tmp_path):
    obs.post("/api/observatory/roots", json={"path": str(tmp_path)})
    obs.delete("/api/observatory/roots/1?keep=true")
    assert obs.get("/api/observatory/root").json() == {
        "root": None,
        "lastScanAt": None,
        "lastScanStatus": None,
        "scanActive": False,
    }


def test_restore_revives_a_library_and_starts_a_scan(libs):
    libs.delete("/api/observatory/roots/1?keep=true")
    before = len(libs.queued)
    r = libs.post("/api/observatory/roots/1/restore")
    assert r.status_code == 200
    body = r.json()
    assert body["id"] == 1 and isinstance(body["jobId"], int) and body["scanActive"] is True
    assert len(libs.queued) == before + 1
    assert libs.get("/api/observatory/folder", params={"root": 1}).status_code == 200


def test_restore_of_a_vanished_folder_is_a_409_in_plain_words(libs):
    libs.delete("/api/observatory/roots/1?keep=true")
    libs.folders[0].rmdir()
    r = libs.post("/api/observatory/roots/1/restore")
    assert r.status_code == 409 and "no longer there" in r.json()["detail"]


def test_deleting_the_data_of_a_live_library_is_409_not_removed(libs):
    r = libs.delete("/api/observatory/roots/1/data")
    assert r.status_code == 409 and r.json()["code"] == "not_removed"


def test_deleting_a_removed_librarys_kept_data(libs):
    _seed(libs.db, "x.jpg")
    libs.put("/api/observatory/favorites", json={"path": "x.jpg", "on": True, "root": 1})
    libs.delete("/api/observatory/roots/1?keep=true")
    assert libs.delete("/api/observatory/roots/1/data").status_code == 204
    assert libs.get("/api/observatory/roots?removed=true").json() == []


def test_removing_every_library_at_once(libs):
    mine, other = _cache_file(1), _cache_file(2)
    r = libs.delete("/api/observatory/roots?keep=true")
    assert r.status_code == 200 and r.json() == {"removed": 2}
    import os

    assert not os.path.exists(mine) and not os.path.exists(other)
    assert libs.get("/api/observatory/roots").json() == []
    assert len(libs.get("/api/observatory/roots?removed=true").json()) == 2


def test_the_removed_flag_is_committed_before_the_jobs_are_cancelled(libs, monkeypatch):
    import app.api.observatory as api

    seen = []
    real = api._cancel_library_jobs

    def spy(main, root_id):
        libs.db.expire_all()
        seen.append(libs.db.get(ObsRoot, root_id).removed_at)
        return real(main, root_id)

    monkeypatch.setattr(api, "_cancel_library_jobs", spy)
    assert libs.delete("/api/observatory/roots/1?keep=true").status_code == 204
    assert len(seen) == 1 and seen[0] is not None


def _running_scan(root_id):
    from app.database import get_db

    s = next(app.dependency_overrides[get_db]())
    try:
        s.add(
            Job(
                type=JobType.OBSERVATORY_SCAN,
                status=JobStatus.RUNNING,
                settings=f'{{"root_id": {root_id}}}',
            )
        )
        s.commit()
    finally:
        s.close()


def test_a_library_still_winding_down_cannot_be_revived(libs):
    libs.delete("/api/observatory/roots/1?keep=true")
    _running_scan(1)  # the old scan has not stopped yet
    r = libs.post("/api/observatory/roots/1/restore")
    assert r.status_code == 409 and "still being removed" in r.json()["detail"]
    r = libs.post("/api/observatory/roots", json={"path": str(libs.folders[0])})
    assert r.status_code == 409 and r.json()["code"] == "library_removing"
    assert [x["id"] for x in libs.get("/api/observatory/roots").json()] == [2]
    assert len(libs.get("/api/observatory/roots?removed=true").json()) == 1


# --- audio start, file count, clear caches -----------------------------------------------


def test_roots_count_listed_files_per_library_in_one_query(two):
    from sqlalchemy import event

    _seed(
        two.db,
        _row("gone.jpg", missing=True),
        _row("clip.mov", kind="video", live_of="p.jpg"),
        _row("b2.jpg", root_id=2),
        _row("b3.jpg", root_id=2),
    )
    engine = two.db.get_bind()
    statements = []

    def tick(conn, cursor, statement, *args):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", tick)
    try:
        roots_ = two.get("/api/observatory/roots").json()
    finally:
        event.remove(engine, "before_cursor_execute", tick)
    assert [r["fileCount"] for r in roots_] == [2, 3]  # no missing file, no Live clip
    # One grouped count each for files, favorites and names, however many libraries there are.
    assert sum("count(" in s.lower() for s in statements) == 3


def test_roots_report_the_favorites_and_names_a_removal_could_keep(two):
    from sqlalchemy import event

    two.db.add_all(
        [
            ObsFavorite(root_id=1, rel_path="a.jpg"),
            ObsFavorite(root_id=1, rel_path="b.jpg"),
            ObsFavorite(root_id=2, rel_path="c.jpg"),
            ObsFolderAlias(root_id=2, folder="x", name="Ex"),
            ObsFolderAlias(root_id=2, folder="y", name="Why"),
        ]
    )
    two.db.commit()
    engine = two.db.get_bind()
    statements = []

    def tick(conn, cursor, statement, *args):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", tick)
    try:
        roots_ = two.get("/api/observatory/roots").json()
    finally:
        event.remove(engine, "before_cursor_execute", tick)
    assert [(r["favorites"], r["names"]) for r in roots_] == [(2, 0), (1, 2)]
    assert sum("count(" in s.lower() for s in statements) == 3
    # The same meaning as the removed list's counts.
    two.delete("/api/observatory/roots/2?keep=true")
    kept = two.get("/api/observatory/roots?removed=true").json()
    assert [(k["favorites"], k["names"]) for k in kept] == [(1, 2)]
    back = two.post("/api/observatory/roots/2/restore").json()
    assert (back["favorites"], back["names"]) == (1, 2)


def test_audio_start_is_set_normalised_and_cleared(two):
    import unicodedata

    nfd = unicodedata.normalize("NFD", "Caf\u00e9")
    _seed(two.db, _row(unicodedata.normalize("NFC", "Caf\u00e9/y.mp3")))
    r = two.patch("/api/observatory/roots/1", json={"audioStart": nfd + "/"})
    assert r.status_code == 200, r.text
    assert r.json()["audioStart"] == unicodedata.normalize("NFC", "Caf\u00e9")
    assert two.get("/api/observatory/roots").json()[0]["audioStart"] == r.json()["audioStart"]
    for clear in (None, ""):
        two.patch("/api/observatory/roots/1", json={"audioStart": "2023"})
        r = two.patch("/api/observatory/roots/1", json={"audioStart": clear})
        assert r.status_code == 200 and r.json()["audioStart"] is None


def test_audio_start_refuses_an_unknown_folder(two):
    r = two.patch("/api/observatory/roots/1", json={"audioStart": "nope"})
    assert r.status_code == 400
    assert r.json()["detail"] == "That folder is not in this library"
    assert two.patch("/api/observatory/roots/1", json={"audioStart": "a/../b"}).status_code == 400
    # a folder of the other library does not count
    two.db.execute(insert(ObsEntry), [_row("only_b/x.jpg", root_id=2)])
    two.db.commit()
    assert two.patch("/api/observatory/roots/1", json={"audioStart": "only_b"}).status_code == 400


def test_audio_start_on_a_removed_or_unknown_library_is_404(libs):
    libs.delete("/api/observatory/roots/1?keep=false")
    assert libs.patch("/api/observatory/roots/1", json={"audioStart": None}).status_code == 404
    assert libs.patch("/api/observatory/roots/99", json={"audioStart": None}).status_code == 404


def test_clear_caches_removes_every_librarys_files(libs):
    first, second = _cache_file(1), _cache_file(2)
    r = libs.post("/api/observatory/cache/clear")
    assert r.status_code == 200 and r.json() == {"removed": 2}
    import os

    assert not os.path.exists(first) and not os.path.exists(second)
    assert libs.post("/api/observatory/cache/clear").json() == {"removed": 0}


def test_folder_sort_by_modified_uses_the_files_own_mtime(obs):
    _media_folder(obs)
    # mtime: c 150, d 4, b 2, a 1 (newest first), whatever the scan stamped or the file says.
    assert _sorted_names(obs, sort="modified") == ["c.jpg", "d.mp4", "b.flac", "a.mp3"]
    assert _sorted_names(obs, sort="modified", dir="asc") == ["a.mp3", "b.flac", "d.mp4", "c.jpg"]


def test_entries_report_when_the_scan_first_saw_them(obs):
    _seed(obs.db, _row("m/a.jpg", added_at=123.0), _row("m/b.jpg"))
    entries = obs.get("/api/observatory/folder", params={"path": "m"}).json()["entries"]
    by_name = {e["name"]: e for e in entries}
    assert by_name["a.jpg"]["addedAt"] == 123.0
    assert by_name["b.jpg"]["addedAt"] is None


# --- refresh data -------------------------------------------------------------------------


def test_refresh_without_a_root_is_a_400(obs):
    r = obs.post("/api/observatory/refresh")
    assert r.status_code == 400 and r.json()["detail"] == "No folder chosen yet"


def test_refresh_queues_a_refresh_job_and_shares_the_scan_guard(obs, tmp_path):
    roots.add_root(obs.db, str(tmp_path))
    r = obs.post("/api/observatory/refresh")
    assert r.status_code == 200 and isinstance(r.json()["jobId"], int)
    assert len(obs.queued) == 1
    job_id, fn, args = obs.queued[0]
    assert fn is scan_job.run_scan_job and args[-1] is True  # refresh=True travels to the job
    assert obs.post("/api/observatory/refresh").status_code == 409
    again = obs.post("/api/observatory/scan")  # a scan and a refresh never overlap
    assert again.status_code == 409 and again.json()["code"] == "scan_active"
    assert len(obs.queued) == 1


def test_refresh_of_an_unknown_library_is_404(two):
    r = two.post("/api/observatory/refresh", params={"root": 99})
    assert r.status_code == 404 and r.json()["detail"] == "Unknown folder"
