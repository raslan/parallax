"""Observatory catalogue and user-data routes. A private observatory database and tmp media
trees only; the scan queue is faked, so nothing here touches the real data directory."""

import threading
import time

import pytest
from PIL import Image
from sqlalchemy import insert
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.models.job import Job, JobStatus, JobType
from app.models.observatory import ObsEntry, ObsFavorite, ObsFolderAlias, ObsFolderCover
from app.observatory_db import get_obs_db
from app.services import observatory_catalogue as cat
from app.services import observatory_meta as meta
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


def _row(rel, kind="image", size=1, mtime=0.0, taken_at=None, missing=False):
    folder, _, name = rel.rpartition("/")
    return dict(
        rel_path=rel,
        folder=folder,
        name=name,
        name_key=name_key(name),
        kind=kind,
        size=size,
        mtime=mtime,
        taken_at=taken_at,
        missing=missing,
    )


def _seed(obs_db, *rows):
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
    meta.set_meta(obs.db, "root", str(tmp_path))
    meta.set_meta(obs.db, "last_scan_at", "2026-01-02T03:04:05")
    meta.set_meta(obs.db, "last_scan_status", "ok")
    assert obs.get("/api/observatory/root").json() == {
        "root": str(tmp_path),
        "lastScanAt": "2026-01-02T03:04:05",
        "lastScanStatus": "ok",
        "scanActive": False,
    }


# --- scan ---------------------------------------------------------------------------------


def test_scan_without_a_root_is_a_400(obs):
    r = obs.post("/api/observatory/scan")
    assert r.status_code == 400 and r.json()["detail"] == "No folder chosen yet"


def test_scan_queues_a_job_and_refuses_a_second(obs, tmp_path):
    meta.set_meta(obs.db, "root", str(tmp_path))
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
    for module, fn in ((cat, "change_root"), (cat, "get_meta"), (scan_job, "create_scan_job")):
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
        "cover": None,
        "color": None,
        "counts": {"video": 0, "image": 1, "audio": 0, "folders": 2},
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
        "missing",
        "favorite",
    }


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
            ObsFolderAlias(folder="trips", name="Holidays"),
            ObsFolderAlias(folder="trips/rome", name="Roma"),
            ObsFolderCover(folder="trips", cover_rel_path="trips/b.jpg", color="#112233"),
            ObsFavorite(rel_path="trips/b.jpg"),
            ObsFolderAlias(folder="", name="Ignored"),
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
    obs.db.add(ObsFolderAlias(folder="gamma", name="Aardvark"))
    obs.db.commit()
    v = obs.get("/api/observatory/folder", params={"path": ""}).json()
    assert [f["relPath"] for f in v["subfolders"]] == ["gamma", "alpha", "beta"]


def test_a_big_folder_is_fast_and_ordered(obs):
    rows = [_row(f"big/img{i}.jpg", size=i, mtime=float(i)) for i in range(7000)]
    _seed(obs.db, *rows)
    obs.db.add_all([ObsFavorite(rel_path=f"big/img{i}.jpg") for i in range(0, 7000, 7)])
    obs.db.commit()
    start = time.perf_counter()
    r = obs.get("/api/observatory/folder", params={"path": "big"})
    elapsed = time.perf_counter() - start
    assert r.status_code == 200 and elapsed < 2
    entries = r.json()["entries"]
    assert len(entries) == 7000
    assert _names(entries)[:4] == ["img0.jpg", "img1.jpg", "img2.jpg", "img3.jpg"]
    assert entries[7]["favorite"] is True and entries[8]["favorite"] is False
    by_size = obs.get("/api/observatory/folder", params={"path": "big", "sort": "size"}).json()
    assert by_size["entries"][0]["name"] == "img6999.jpg"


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
    obs.db.add(ObsFolderAlias(folder="b", name="Sandy beach"))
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
    obs.db.add(ObsFolderAlias(folder="b", name="Évasion"))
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


def test_older_rows_are_backfilled_with_a_name_key(tmp_path):
    from sqlalchemy import text

    from app.observatory_db import backfill_name_keys, init_observatory_db
    from app.services.sqlite_common import make_sqlite_engine

    e = make_sqlite_engine(str(tmp_path / "old.db"))
    init_observatory_db(e)
    with e.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO obs_entry (rel_path, folder, name, kind, size, mtime, missing) "
                "VALUES ('a/Été.jpg', 'a', 'Été.jpg', 'image', 1, 0, 0)"
            )
        )
    init_observatory_db(e)  # a restart fills it in
    with e.connect() as conn:
        key = conn.execute(text("SELECT name_key FROM obs_entry")).scalar()
    assert key == "ete.jpg"
    assert backfill_name_keys(e) == 0  # idempotent
    e.dispose()


def test_a_scan_writes_the_name_key(obs, tmp_path):
    Image.new("RGB", (4, 4)).save(tmp_path / "Été.jpg")
    sc.scan_root(str(tmp_path), obs.db, NEVER)
    hit = obs.get("/api/observatory/search", params={"q": "ete"}).json()
    assert _names(hit["image"]) == ["Été.jpg"]


def test_search_caps_each_group(obs):
    _seed(obs.db, *[f"many/pic{i:04d}.jpg" for i in range(250)])
    r = obs.get("/api/observatory/search", params={"q": "pic"}).json()
    assert len(r["image"]) == 200 and r["image"][0]["name"] == "pic0000.jpg"


def test_search_carries_favorite_and_missing(obs):
    _seed(obs.db, _row("a/gone.jpg", missing=True))
    obs.db.add(ObsFavorite(rel_path="a/gone.jpg"))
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
    obs.db.add(ObsFavorite(rel_path="old/trip/clip.mp4"))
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
    obs.db.add(ObsFolderAlias(folder="trips", name="Holidays"))
    obs.db.add_all([ObsFavorite(rel_path="trips/b.jpg"), ObsFavorite(rel_path="top.jpg")])
    obs.db.add(ObsFavorite(rel_path="vanished/dir/x.jpg"))
    obs.db.commit()
    r = obs.get("/api/observatory/favorites/folders")
    assert r.status_code == 200
    by = {f["relPath"]: f for f in r.json()}
    assert set(by) == {"", "trips", "vanished/dir"}
    assert by["trips"]["alias"] == "Holidays" and by["trips"]["counts"]["image"] == 2
    assert by["vanished/dir"]["name"] == "dir" and by["vanished/dir"]["counts"]["image"] == 0


def test_favorite_folders_use_a_constant_number_of_queries(obs):
    from sqlalchemy import event

    _seed(obs.db, *[f"f{i}/p.jpg" for i in range(50)])
    obs.db.add_all([ObsFavorite(rel_path=f"f{i}/p.jpg") for i in range(50)])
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
    assert len(count) <= 6


def test_user_data_survives_a_rescan(obs, tmp_path):
    root = tmp_path / "media"
    (root / "sub").mkdir(parents=True)
    Image.new("RGB", (8, 8)).save(root / "sub" / "p.jpg")
    Image.new("RGB", (8, 8)).save(root / "keep.jpg")  # an empty scan would count as unavailable
    sc.scan_root(str(root), obs.db, NEVER)
    obs.put("/api/observatory/favorites", json={"path": "sub/p.jpg", "on": True})
    obs.put("/api/observatory/aliases", json={"folder": "sub", "name": "Mine"})
    obs.put("/api/observatory/covers", json={"folder": "sub", "path": "sub/p.jpg"})

    sc.scan_root(str(root), obs.db, NEVER)
    (root / "sub" / "p.jpg").unlink()
    sc.scan_root(str(root), obs.db, NEVER)  # the file is gone: flagged missing, not forgotten

    favs = obs.get("/api/observatory/favorites").json()
    assert [(e["relPath"], e["missing"]) for e in favs] == [("sub/p.jpg", True)]
    v = obs.get("/api/observatory/folder", params={"path": "sub"}).json()
    assert v["folder"]["alias"] == "Mine" and v["folder"]["cover"] == "sub/p.jpg"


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
    assert cleared.json()["cover"] is None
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


# --- init -------------------------------------------------------------------------------


def test_every_route_needs_signing_in(anon_client):
    for method, path in [
        ("GET", "/api/observatory/root"),
        ("GET", "/api/observatory/folder"),
        ("GET", "/api/observatory/search"),
        ("GET", "/api/observatory/favorites"),
        ("PUT", "/api/observatory/aliases"),
    ]:
        assert anon_client.request(method, path).status_code == 401
