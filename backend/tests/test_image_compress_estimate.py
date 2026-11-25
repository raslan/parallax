import threading

import pytest
from PIL import Image
from sqlalchemy.orm import sessionmaker

from app.api import image_compress as api
from app.models.image import ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.services import image_compress_estimate as est
from app.services.image_compress_io import EncodeError
from app.services.upscale_image_io import UnsupportedImage


class Clock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t


@pytest.fixture
def fake_encode(monkeypatch):
    calls = []

    def encode(path, fmt, quality, max_resolution, strip):
        calls.append(path)
        return 50, (10, 10)

    monkeypatch.setattr(est, "encode_to_bytes", encode)
    monkeypatch.setattr(est, "_pixels", lambda path: None)
    return calls


def run(rows, **kw):
    return est.estimate(rows, "same", 80, None, False, time_budget=kw.pop("time_budget", 60), **kw)


def rows_of(ext, sizes, start=1):
    return [(start + i, f"/x/{ext}{i}.{ext}", s) for i, s in enumerate(sizes)]


def test_small_group_uses_all_files_and_is_estimated(fake_encode):
    out = run(rows_of("png", [100, 200]))
    g = out["groups"]["png"]
    assert (g["sampled"], g["files"], g["estimated"]) == (2, 2, True)
    assert (g["size_in"], g["size_out"]) == (300, 100)


def test_large_group_samples_four_spread_by_size(fake_encode):
    rows = rows_of("jpg", list(range(10, 110, 10)))
    out = run(rows)
    g = out["groups"]["jpg"]
    assert (g["sampled"], g["files"], g["estimated"]) == (4, 10, True)
    # the first pass takes three spread rows (10, 50, 100), the second adds one more
    assert sorted(s["size_in"] for s in out["samples"]) == [10, 40, 50, 100]


def test_jpeg_and_jpg_merge(fake_encode):
    out = run([(1, "/a.jpg", 5), (2, "/b.JPEG", 6)])
    assert list(out["groups"]) == ["jpg"]


def test_large_group_needs_three_usable_samples(monkeypatch):
    n = {"i": 0}

    def encode(path, *a):
        n["i"] += 1
        if n["i"] > 2:
            raise UnsupportedImage("nope")
        return 10, (1, 1)

    monkeypatch.setattr(est, "encode_to_bytes", encode)
    monkeypatch.setattr(est, "_pixels", lambda path: None)
    out = run(rows_of("jpg", [1, 2, 3, 4, 5, 6]))
    g = out["groups"]["jpg"]
    assert g["sampled"] == 2
    assert g["estimated"] is False


def test_encode_error_is_not_a_usable_sample(monkeypatch):
    def encode(path, *a):
        raise EncodeError("could not encode image")

    monkeypatch.setattr(est, "encode_to_bytes", encode)
    monkeypatch.setattr(est, "_pixels", lambda path: None)
    g = run(rows_of("png", [1, 2]))["groups"]["png"]
    assert (g["sampled"], g["estimated"]) == (0, False)


def test_failing_encode_is_not_a_usable_sample(monkeypatch):
    def encode(path, *a):
        raise OSError("broken")

    monkeypatch.setattr(est, "encode_to_bytes", encode)
    monkeypatch.setattr(est, "_pixels", lambda path: None)
    out = run(rows_of("png", [1, 2]))
    g = out["groups"]["png"]
    assert (g["sampled"], g["estimated"], g["size_in"]) == (0, False, 0)
    assert out["samples"] == []


def test_total_cap_and_groups_ordered_by_bytes(fake_encode):
    rows = []
    for k, ext in enumerate(["jpg", "png", "webp", "gif", "bmp"]):
        rows += rows_of(ext, [10 * (k + 1)] * 5, start=100 * k)
    out = run(rows)
    assert len(out["samples"]) == est.TOTAL
    # every group gets 3 samples first; the one spare sample goes to bmp, the group with most bytes
    assert out["groups"]["bmp"]["sampled"] == 4
    assert out["groups"]["jpg"]["sampled"] == 3
    assert out["groups"]["jpg"]["files"] == 5


def test_slow_big_group_cannot_starve_the_others(monkeypatch):
    """The first pass gives every group MIN_USABLE samples before any group is filled up."""
    clock = Clock()

    def encode(path, *a):
        clock.t += 1
        return 10, (1, 1)

    monkeypatch.setattr(est, "encode_to_bytes", encode)
    monkeypatch.setattr(est, "_pixels", lambda path: None)
    rows = rows_of("png", [1000] * 6) + rows_of("jpg", [10] * 6, start=100)
    out = est.estimate(rows, "same", 80, None, False, time_budget=5.5, now=clock)
    assert out["groups"]["png"]["sampled"] == 3
    assert out["groups"]["jpg"]["sampled"] == 3
    assert out["groups"]["jpg"]["estimated"] is True
    assert out["budget_exhausted"] is True


def test_time_budget_stops_sampling(monkeypatch):
    clock = Clock()

    def encode(path, *a):
        clock.t += 5
        return 10, (1, 1)

    monkeypatch.setattr(est, "encode_to_bytes", encode)
    monkeypatch.setattr(est, "_pixels", lambda path: None)
    out = est.estimate(
        rows_of("jpg", [1, 2, 3, 4, 5, 6]), "same", 80, None, False, time_budget=8, now=clock
    )
    assert out["budget_exhausted"] is True
    assert len(out["samples"]) == 2


def test_budget_not_exhausted_when_finished(fake_encode):
    assert run(rows_of("jpg", [1, 2]))["budget_exhausted"] is False


def test_oversized_file_is_not_sampled(monkeypatch, fake_encode):
    monkeypatch.setattr(est, "_pixels", lambda path: est.MAX_SAMPLE_PIXELS + 1)
    out = run(rows_of("jpg", [1, 2]))
    assert fake_encode == []
    assert out["groups"]["jpg"]["sampled"] == 0
    assert out["groups"]["jpg"]["estimated"] is False


def test_empty_rows(fake_encode):
    out = run([])
    assert out == {"samples": [], "groups": {}, "budget_exhausted": False}


# --- route ---------------------------------------------------------------


@pytest.fixture
def seeded(engine, tmp_path, monkeypatch):
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(api, "SessionLocal", factory)
    db = factory()
    lib = ImageLibrary(name="E", path=str(tmp_path))
    db.add(lib)
    db.commit()
    ids = []
    for name, status, make in [
        ("a.jpg", ImageStatus.SCANNED, True),
        ("b.jpg", ImageStatus.QUARANTINED, True),
        ("c.jpg", ImageStatus.SCANNED, False),
    ]:
        p = tmp_path / name
        if make:
            p.write_bytes(b"x" * 10)
        row = ImageFile(
            library_id=lib.id,
            path=str(p),
            filename=name,
            extension=".jpg",
            size=10,
            status=status,
        )
        db.add(row)
        db.commit()
        ids.append(row.id)
    lib_id = lib.id
    db.close()
    yield ids
    db = factory()
    db.query(ImageFile).filter(ImageFile.library_id == lib_id).delete()
    db.query(ImageLibrary).filter(ImageLibrary.id == lib_id).delete()
    db.commit()
    db.close()


def _real_images(tmp_path):
    jpg, png = tmp_path / "r.jpg", tmp_path / "r.png"
    Image.effect_noise((64, 48), 40).convert("RGB").save(jpg)
    Image.new("RGB", (32, 32), (200, 10, 10)).save(png)
    return jpg, png


def test_estimate_real_images_unmocked(tmp_path):
    jpg, png = _real_images(tmp_path)
    rows = [(1, str(jpg), jpg.stat().st_size), (2, str(png), png.stat().st_size)]
    out = run(rows)
    assert set(out["groups"]) == {"jpg", "png"}
    assert all(s["size_out"] > 0 for s in out["samples"])
    assert len(out["samples"]) == 2
    assert out["groups"]["jpg"]["estimated"] and out["groups"]["png"]["estimated"]


def test_real_pixel_cap_skips_without_attempt(tmp_path, monkeypatch):
    jpg, png = _real_images(tmp_path)  # 64x48 = 3072 px, 32x32 = 1024 px
    monkeypatch.setattr(est, "MAX_SAMPLE_PIXELS", 2000)
    calls = []
    real = est.encode_to_bytes
    monkeypatch.setattr(est, "encode_to_bytes", lambda *a: calls.append(a[0]) or real(*a))
    rows = [(1, str(jpg), 10), (2, str(png), 10)]
    out = run(rows)
    assert calls == [str(png)]
    assert out["groups"]["jpg"]["sampled"] == 0 and not out["groups"]["jpg"]["estimated"]
    assert out["groups"]["png"]["sampled"] == 1


def test_route_real_images_unmocked(client, engine, tmp_path, monkeypatch):
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(api, "SessionLocal", factory)
    jpg, png = _real_images(tmp_path)
    lib_id = None
    try:
        db = factory()
        lib = ImageLibrary(name="R", path=str(tmp_path))
        db.add(lib)
        db.commit()
        lib_id = lib.id
        ids = []
        for p in (jpg, png):
            row = ImageFile(
                library_id=lib_id,
                path=str(p),
                filename=p.name,
                extension=p.suffix,
                size=p.stat().st_size,
                status=ImageStatus.SCANNED,
            )
            db.add(row)
            db.commit()
            ids.append(row.id)
        db.close()
        r = client.post("/api/image-compress/estimate", json={**BODY, "file_ids": ids})
        assert r.status_code == 200
        data = r.json()
        assert {s["group"] for s in data["samples"]} == {"jpg", "png"}
        assert all(s["size_out"] > 0 for s in data["samples"])
    finally:
        if lib_id is not None:
            db = factory()
            db.query(ImageFile).filter(ImageFile.library_id == lib_id).delete()
            db.query(ImageLibrary).filter(ImageLibrary.id == lib_id).delete()
            db.commit()
            db.close()


BODY = {"format": "same", "quality": 80, "max_resolution": None, "strip_metadata": False}


def test_route_422_empty_and_unknown(client, seeded):
    assert (
        client.post("/api/image-compress/estimate", json={**BODY, "file_ids": []}).status_code
        == 422
    )
    r = client.post("/api/image-compress/estimate", json={**BODY, "file_ids": [999999]})
    assert r.status_code == 422
    assert r.json()["detail"] == "One or more file IDs not found"


def test_route_skips_quarantined_and_missing(client, seeded, monkeypatch):
    monkeypatch.setattr(est, "encode_to_bytes", lambda *a: (4, (1, 1)))
    monkeypatch.setattr(est, "_pixels", lambda path: None)
    r = client.post("/api/image-compress/estimate", json={**BODY, "file_ids": seeded})
    assert r.status_code == 200
    data = r.json()
    assert [s["id"] for s in data["samples"]] == [seeded[0]]
    assert data["groups"]["jpg"]["files"] == 1


def test_route_closes_session_before_encoding(client, seeded, monkeypatch):
    state = {"open": 0, "seen_open": None}
    real = api.SessionLocal

    class Tracked:
        def __init__(self):
            self.s = real()
            state["open"] += 1

        def __getattr__(self, name):
            return getattr(self.s, name)

        def close(self):
            state["open"] -= 1
            self.s.close()

    def encode(*a):
        state["seen_open"] = state["open"]
        return 4, (1, 1)

    monkeypatch.setattr(api, "SessionLocal", Tracked)
    monkeypatch.setattr(est, "encode_to_bytes", encode)
    monkeypatch.setattr(est, "_pixels", lambda path: None)
    r = client.post("/api/image-compress/estimate", json={**BODY, "file_ids": seeded})
    assert r.status_code == 200
    assert state["seen_open"] == 0


def test_route_stats_files_off_the_event_loop(client, seeded, monkeypatch):
    threads = {}
    real_isfile = api.os.path.isfile
    real_session = api.SessionLocal

    class Loop:  # the route's own session calls run on the event loop's thread
        def __init__(self):
            self.s = real_session()

        def __getattr__(self, name):
            return getattr(self.s, name)

        def close(self):
            threads["loop"] = threading.get_ident()
            self.s.close()

    def isfile(p):
        threads["isfile"] = threading.get_ident()
        return real_isfile(p)

    monkeypatch.setattr(api, "SessionLocal", Loop)
    monkeypatch.setattr(api.os.path, "isfile", isfile)
    monkeypatch.setattr(est, "encode_to_bytes", lambda *a: (4, (1, 1)))
    monkeypatch.setattr(est, "_pixels", lambda path: None)
    r = client.post("/api/image-compress/estimate", json={**BODY, "file_ids": seeded})
    assert r.status_code == 200
    assert threads["isfile"] != threads["loop"]


def test_route_requires_auth(anon_client):
    r = anon_client.post("/api/image-compress/estimate", json={**BODY, "file_ids": [1]})
    assert r.status_code == 401
