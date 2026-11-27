"""Observatory Live Photos: a photo is paired with its clip (read-only), the clip is hidden from the
listings but still served, and the pairing is cached in the catalogue. Real tiny files in tmp
trees; only exiftool is faked (the way `test_live_photo.py` does it)."""

import json
import os

import pytest
from PIL import Image
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.models.job import Job, JobStatus, JobType
from app.models.observatory import ObsEntry, ObsFavorite
from app.observatory_db import get_obs_db
from app.services import live_photo
from app.services import observatory_catalogue as cat
from app.services import observatory_live as live
from app.services import observatory_roots as roots
from app.services import observatory_scan_job as scan_job
from app.services import observatory_scanner as sc

API = "/api/observatory"
NEVER = lambda: False  # noqa: E731


@pytest.fixture
def obs(client, obs_db):
    Session = sessionmaker(bind=obs_db.get_bind())

    def override():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_obs_db] = override
    client.db = obs_db
    yield client


@pytest.fixture
def exif(monkeypatch):
    """Fake exiftool: `ids` maps a basename to its ContentIdentifier; `calls` records runs."""
    state = {"ids": {}, "calls": []}

    def run(cmd):
        state["calls"].append(cmd)
        entries = []
        for arg in cmd[cmd.index("--") + 1 :]:
            entry = {"SourceFile": arg}
            ident = state["ids"].get(os.path.basename(arg))
            if ident:
                group = "Keys" if arg.lower().endswith(".mov") else "Apple"
                entry[f"{group}:ContentIdentifier"] = ident
            entries.append(entry)
        return json.dumps(entries)

    monkeypatch.setattr(live_photo, "_run", run)
    return type("Exif", (), state)


def _write(root, rel, data=b"x"):
    path = os.path.join(root, *rel.split("/"))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    return path


def _jpeg(root, rel):
    path = _write(root, rel)
    Image.new("RGB", (8, 8), (9, 9, 9)).save(path, "JPEG")
    return path


def _scan(db, root):
    rid = roots.add_root(db, root).id
    sc.scan_root(rid, db, NEVER)
    return rid


def _post(obs, paths, root=None):
    body = {"paths": paths}
    if root is not None:
        body["root"] = root
    return obs.post(f"{API}/live-clips", json=body)


def _pair(tmp_path, exif):
    root = str(tmp_path)
    _jpeg(root, "trip/IMG_1.jpg")
    _write(root, "trip/IMG_1.MOV", b"clipbytes")
    exif.ids.update({"IMG_1.jpg": "AA", "IMG_1.MOV": "AA"})
    return root


def test_a_provable_pair_is_returned(obs, obs_db, tmp_path, exif):
    root = _pair(tmp_path, exif)
    _scan(obs_db, root)
    r = _post(obs, ["trip/IMG_1.jpg"])
    assert r.status_code == 200
    assert r.json() == {"clips": {"trip/IMG_1.jpg": "trip/IMG_1.MOV"}}


def test_an_ambiguous_case_only_pair_is_not_paired(obs, obs_db, tmp_path, exif):
    root = str(tmp_path)
    _jpeg(root, "IMG_1.jpg")
    _write(root, "IMG_1.MOV")
    _write(root, "IMG_1.mov")
    exif.ids.update({"IMG_1.jpg": "AA", "IMG_1.MOV": "AA", "IMG_1.mov": "AA"})
    if not {"IMG_1.MOV", "IMG_1.mov"} <= set(os.listdir(root)):
        pytest.skip("case-insensitive filesystem")
    _scan(obs_db, root)
    assert _post(obs, ["IMG_1.jpg"]).json() == {"clips": {"IMG_1.jpg": None}}


def test_a_symlinked_clip_is_ignored(obs, obs_db, tmp_path, exif):
    root = tmp_path / "lib"
    outside = tmp_path / "outside.mov"
    outside.write_bytes(b"secret")
    root.mkdir()
    _jpeg(str(root), "IMG_1.jpg")
    os.symlink(outside, root / "IMG_1.MOV")
    exif.ids.update({"IMG_1.jpg": "AA", "IMG_1.MOV": "AA", "outside.mov": "AA"})
    _scan(obs_db, str(root))
    assert _post(obs, ["IMG_1.jpg"]).json() == {"clips": {"IMG_1.jpg": None}}


def test_an_uncatalogued_clip_is_null_and_not_cached(obs, obs_db, tmp_path, exif):
    root = _pair(tmp_path, exif)
    rid = _scan(obs_db, root)
    obs_db.query(ObsEntry).filter_by(rel_path="trip/IMG_1.MOV").delete()
    obs_db.commit()
    assert _post(obs, ["trip/IMG_1.jpg"]).json()["clips"] == {"trip/IMG_1.jpg": None}
    assert obs_db.get(ObsEntry, (rid, "trip/IMG_1.jpg")).live_sig is None


def test_non_images_and_unknown_paths_map_to_null(obs, obs_db, tmp_path, exif):
    root = _pair(tmp_path, exif)
    _scan(obs_db, root)
    paths = ["trip/IMG_1.MOV", "trip/nope.jpg", ""]
    assert _post(obs, paths).json() == {"clips": dict.fromkeys(paths)}


@pytest.mark.parametrize("bad", ["../x.jpg", "a/../b.jpg", "a\\b.jpg", "a\x00b.jpg"])
def test_a_bad_path_is_a_400(obs, obs_db, tmp_path, bad):
    roots.add_root(obs_db, str(tmp_path))
    assert _post(obs, [bad]).status_code == 400


def test_more_than_500_paths_are_refused(obs, obs_db, tmp_path):
    roots.add_root(obs_db, str(tmp_path))
    assert _post(obs, [f"{i}.jpg" for i in range(501)]).status_code == 422
    assert _post(obs, [f"{i}.jpg" for i in range(500)]).status_code == 200


def test_no_root_and_unknown_root(obs):
    assert _post(obs, ["a.jpg"]).json() == {"clips": {"a.jpg": None}}
    assert _post(obs, ["a.jpg"], root=99).status_code == 404


def test_the_clip_is_hidden_from_listings_but_still_served(obs, obs_db, tmp_path, exif):
    root = _pair(tmp_path, exif)
    _write(root, "trip/other.mp4")
    _scan(obs_db, root)
    # Before pairing nothing is hidden.
    names = [e["name"] for e in obs.get(f"{API}/folder?path=trip").json()["entries"]]
    assert "IMG_1.MOV" in names
    _post(obs, ["trip/IMG_1.jpg"])

    view = obs.get(f"{API}/folder?path=trip").json()
    assert sorted(e["name"] for e in view["entries"]) == ["IMG_1.jpg", "other.mp4"]
    assert view["folder"]["counts"]["video"] == 1
    assert obs.get(f"{API}/folder?path=trip&kind=video").json()["entries"][0]["name"] == "other.mp4"
    assert obs.get(f"{API}/folder").json()["subfolders"][0]["counts"]["video"] == 1
    assert obs.get(f"{API}/search?q=IMG_1").json()["video"] == []
    assert obs.get(f"{API}/file?path=trip/IMG_1.MOV").content == b"clipbytes"


def test_entries_carry_the_cached_clip(obs, obs_db, tmp_path, exif):
    root = _pair(tmp_path, exif)
    _scan(obs_db, root)
    before = obs.get(f"{API}/folder?path=trip").json()["entries"]
    photo = next(e for e in before if e["name"] == "IMG_1.jpg")
    assert (photo["liveClip"], photo["liveChecked"]) == (None, False)
    _post(obs, ["trip/IMG_1.jpg"])
    after = obs.get(f"{API}/folder?path=trip").json()["entries"]
    assert [(e["liveClip"], e["liveChecked"]) for e in after] == [("trip/IMG_1.MOV", True)]


def test_pairing_is_cached_and_a_changed_photo_recomputes(obs, obs_db, tmp_path, exif):
    root = _pair(tmp_path, exif)
    rid = _scan(obs_db, root)
    _post(obs, ["trip/IMG_1.jpg"])
    runs = len(exif.calls)
    assert runs >= 1
    assert _post(obs, ["trip/IMG_1.jpg"]).json()["clips"]["trip/IMG_1.jpg"] == "trip/IMG_1.MOV"
    assert len(exif.calls) == runs  # nothing re-read

    row = obs_db.get(ObsEntry, (rid, "trip/IMG_1.jpg"))
    row.size += 1  # the catalogue now sees a different file
    obs_db.commit()
    exif.ids["IMG_1.MOV"] = "ZZ"  # and the clip no longer matches
    assert _post(obs, ["trip/IMG_1.jpg"]).json()["clips"]["trip/IMG_1.jpg"] is None
    assert len(exif.calls) > runs
    obs_db.expire_all()
    assert obs_db.get(ObsEntry, (rid, "trip/IMG_1.MOV")).live_of is None  # visible again


def test_two_roots_are_isolated(obs, obs_db, tmp_path, exif):
    a, b = tmp_path / "a", tmp_path / "b"
    for r in (a, b):
        _jpeg(str(r), "IMG_1.jpg")
        _write(str(r), "IMG_1.MOV")
    exif.ids.update({"IMG_1.jpg": "AA", "IMG_1.MOV": "AA"})
    ra, rb = _scan(obs_db, str(a)), _scan(obs_db, str(b))
    assert _post(obs, ["IMG_1.jpg"], root=ra).json()["clips"] == {"IMG_1.jpg": "IMG_1.MOV"}
    obs_db.expire_all()
    assert obs_db.get(ObsEntry, (ra, "IMG_1.MOV")).live_of == "IMG_1.jpg"
    assert obs_db.get(ObsEntry, (rb, "IMG_1.MOV")).live_of is None
    assert obs_db.get(ObsEntry, (rb, "IMG_1.jpg")).live_sig is None


def test_the_session_is_not_held_while_files_are_read(obs, obs_db, tmp_path, exif, monkeypatch):
    root = _pair(tmp_path, exif)
    _scan(obs_db, root)
    seen = []
    real = live_photo.find_clips

    def spy(paths):
        seen.append(obs_db.in_transaction())
        return real(paths)

    monkeypatch.setattr(live_photo, "find_clips", spy)
    _post(obs, ["trip/IMG_1.jpg"])
    assert seen == [False]


def test_the_scan_pairs_only_folders_that_hold_a_matching_clip(obs_db, tmp_path, exif, monkeypatch):
    root = str(tmp_path)
    _jpeg(root, "live/IMG_1.jpg")
    _write(root, "live/IMG_1.MOV")
    _jpeg(root, "plain/a.jpg")
    _write(root, "plain/b.mp4")  # a video, but never a clip
    _jpeg(root, "live/solo.jpg")  # same folder, no matching stem
    exif.ids.update({"IMG_1.jpg": "AA", "IMG_1.MOV": "AA"})
    rid = _scan(obs_db, root)

    asked = []
    real = live_photo.find_clips
    monkeypatch.setattr(live_photo, "find_clips", lambda p: asked.append(list(p)) or real(p))
    live.refresh_root(obs_db, rid, NEVER)

    assert [os.path.basename(p) for batch in asked for p in batch] == ["IMG_1.jpg"]
    obs_db.expire_all()
    rows = {e.rel_path: e for e in obs_db.query(ObsEntry)}
    assert rows["live/IMG_1.jpg"].live_clip == "live/IMG_1.MOV"
    assert rows["live/IMG_1.MOV"].live_of == "live/IMG_1.jpg"
    # Everything else is answered without a read: checked, no clip.
    assert all(
        rows[r].live_sig is not None and rows[r].live_clip is None
        for r in ("plain/a.jpg", "live/solo.jpg")
    )
    asked.clear()
    live.refresh_root(obs_db, rid, NEVER)
    assert asked == []  # a second pass has nothing new to ask


def test_a_clip_whose_photo_is_missing_is_listed_again(obs, obs_db, tmp_path, exif):
    root = _pair(tmp_path, exif)
    rid = _scan(obs_db, root)
    _post(obs, ["trip/IMG_1.jpg"])
    os.remove(os.path.join(root, "trip", "IMG_1.jpg"))
    sc.scan_root(rid, obs_db, NEVER)
    live.refresh_root(obs_db, rid, NEVER)
    names = [e["name"] for e in obs.get(f"{API}/folder?path=trip").json()["entries"]]
    assert "IMG_1.MOV" in names


def test_a_deleted_clip_leaves_its_photo_unpaired(obs, obs_db, tmp_path, exif):
    root = _pair(tmp_path, exif)
    rid = _scan(obs_db, root)
    _post(obs, ["trip/IMG_1.jpg"])
    os.remove(os.path.join(root, "trip", "IMG_1.MOV"))
    sc.scan_root(rid, obs_db, NEVER)
    live.refresh_root(obs_db, rid, NEVER)
    obs_db.expire_all()
    assert obs_db.get(ObsEntry, (rid, "trip/IMG_1.jpg")).live_clip is None
    assert obs_db.get(ObsEntry, (rid, "trip/IMG_1.MOV")) is None


def test_the_scan_job_runs_the_pairing(fs_db, obs_db, tmp_path, exif, monkeypatch):
    from tests.test_observatory_scanner import _Keep, _new_job

    monkeypatch.setattr(scan_job, "SessionLocal", fs_db)
    monkeypatch.setattr(scan_job, "ObsSession", lambda: _Keep(obs_db))
    root = _pair(tmp_path, exif)
    rid = roots.add_root(obs_db, root).id
    jid = _new_job(fs_db, rid)
    scan_job.run_scan_job(jid, rid, root)
    s = fs_db()
    try:
        assert s.get(Job, jid).status == JobStatus.COMPLETED
        assert JobType.OBSERVATORY_SCAN
    finally:
        s.close()
    obs_db.expire_all()
    assert obs_db.get(ObsEntry, (rid, "trip/IMG_1.MOV")).live_of == "trip/IMG_1.jpg"


def test_a_pairing_failure_does_not_fail_the_scan(fs_db, obs_db, tmp_path, exif, monkeypatch):
    from tests.test_observatory_scanner import _Keep, _new_job

    monkeypatch.setattr(scan_job, "SessionLocal", fs_db)
    monkeypatch.setattr(scan_job, "ObsSession", lambda: _Keep(obs_db))
    monkeypatch.setattr(live_photo, "find_clips", lambda p: 1 / 0)
    root = _pair(tmp_path, exif)
    rid = roots.add_root(obs_db, root).id
    jid = _new_job(fs_db, rid)
    scan_job.run_scan_job(jid, rid, root)
    s = fs_db()
    try:
        assert s.get(Job, jid).status == JobStatus.COMPLETED
    finally:
        s.close()


def test_the_catalogue_columns_exist_on_an_older_database(tmp_path):
    from sqlalchemy import inspect, text

    from app.observatory_db import init_observatory_db
    from app.services.sqlite_common import make_sqlite_engine

    e = make_sqlite_engine(str(tmp_path / "o.db"))
    init_observatory_db(e)
    with e.begin() as conn:
        for col in ("live_clip", "live_of", "live_sig"):
            conn.execute(text(f"ALTER TABLE obs_entry DROP COLUMN {col}"))
    init_observatory_db(e)
    have = {c["name"] for c in inspect(e).get_columns("obs_entry")}
    assert {"live_clip", "live_of", "live_sig"} <= have
    e.dispose()


def test_a_starred_clip_is_kept_but_not_listed_while_paired(obs, obs_db, tmp_path, exif):
    root = _pair(tmp_path, exif)
    rid = _scan(obs_db, root)
    assert (
        obs.put(f"{API}/favorites", json={"path": "trip/IMG_1.MOV", "on": True}).status_code == 200
    )
    assert [e["name"] for e in obs.get(f"{API}/favorites").json()] == ["IMG_1.MOV"]
    _post(obs, ["trip/IMG_1.jpg"])

    assert obs.get(f"{API}/favorites").json() == []
    assert obs.get(f"{API}/favorites/folders").json() == []
    assert obs_db.query(ObsFavorite).filter_by(root_id=rid, rel_path="trip/IMG_1.MOV").count() == 1

    # The photo changes and no longer pairs: the clip is listed again, still starred.
    obs_db.get(ObsEntry, (rid, "trip/IMG_1.jpg")).size += 1
    obs_db.commit()
    exif.ids["IMG_1.MOV"] = "ZZ"
    _post(obs, ["trip/IMG_1.jpg"])
    assert [e["name"] for e in obs.get(f"{API}/favorites").json()] == ["IMG_1.MOV"]
    assert [f["relPath"] for f in obs.get(f"{API}/favorites/folders").json()] == ["trip"]


def test_the_view_helpers_agree(obs_db, tmp_path, exif):
    root = _pair(tmp_path, exif)
    rid = _scan(obs_db, root)
    live.refresh_root(obs_db, rid, NEVER)
    view = cat.folder_view(obs_db, rid, "trip", None, "name")
    assert [e["name"] for e in view["entries"]] == ["IMG_1.jpg"]
