"""Observatory file, thumbnail and stream serving. A private observatory database and tmp media
trees only; ffmpeg and the HLS session are faked, the thumbnail cache is a tmp folder."""

import io
import os
import unicodedata

import pytest
from PIL import Image
from sqlalchemy import insert
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.models.observatory import ObsEntry
from app.observatory_db import get_obs_db
from app.services import observatory_files as of
from app.services import observatory_roots as roots
from app.services import stream_cache
from app.services.observatory_keys import name_key
from tests.image_samples import make_exif

API = "/api/observatory"
SECRET = b"outside-secret"


@pytest.fixture
def obs(client, obs_db, tmp_path, monkeypatch):
    Session = sessionmaker(bind=obs_db.get_bind())

    def override():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_obs_db] = override
    monkeypatch.setattr(of, "THUMB_DIR", str(tmp_path / "thumbs"))
    of._placeholder.cache_clear()
    client.db = obs_db
    yield client


def _jpeg(path, size=(40, 20), orientation=None):
    img = Image.new("RGB", size, (200, 40, 40))
    if orientation:
        img.save(path, "JPEG", exif=make_exif(orientation).tobytes())
    else:
        img.save(path, "JPEG")


def _row(rel, kind="image", root_id=1, missing=False, disk_rel=None, mtime=1.0):
    folder, _, name = rel.rpartition("/")
    return dict(
        root_id=root_id,
        rel_path=rel,
        folder=folder,
        name=name,
        name_key=name_key(name),
        kind=kind,
        size=1,
        mtime=mtime,
        missing=missing,
        disk_rel=disk_rel,
    )


@pytest.fixture
def tree(obs, tmp_path):
    """root/ with real media, hostile entries, and an outside file; catalogued in obs_entry."""
    base = tmp_path / "media"
    root = base / "root"
    (root / "sub").mkdir(parents=True)
    (root / ".hid").mkdir()
    (base / "root-evil").mkdir()
    (base / "outside.jpg").write_bytes(SECRET)
    (base / "root-evil" / "x.jpg").write_bytes(SECRET)
    _jpeg(root / "a.jpg")
    _jpeg(root / "rot.jpg", orientation=6)
    _jpeg(root / "sub" / "x.jpg")
    _jpeg(root / ".hid" / "h.jpg")
    (root / "a.mp3").write_bytes(b"0123456789" * 10)
    (root / "v.mp4").write_bytes(b"")
    (root / "bad.jpg").write_bytes(b"")
    (root / "notes.txt").write_bytes(b"hello")
    (root / "link.jpg").symlink_to(base / "outside.jpg")
    (root / "inlink.jpg").symlink_to(root / "a.jpg")
    root_real = str(root.resolve())
    roots.add_root(obs.db, root_real)
    rows = [
        _row("a.jpg"),
        _row("rot.jpg"),
        _row("sub/x.jpg"),
        _row(".hid/h.jpg"),
        _row("a.mp3", "audio"),
        _row("v.mp4", "video"),
        _row("bad.jpg"),
        _row("notes.txt", "document"),
        _row("link.jpg"),
        _row("inlink.jpg"),
        _row("evil.jpg", disk_rel="../root-evil/x.jpg"),
        _row("gone.jpg"),
        _row("flagged.jpg", missing=True),
        _row("flagged2.jpg", missing=True),
    ]
    _jpeg(root / "flagged.jpg")
    obs.db.execute(insert(ObsEntry), rows)
    obs.db.commit()
    return root


@pytest.fixture
def streams(monkeypatch):
    seen = []
    status = {"status": "running", "progress": 0.0, "error": None, "mode": "hls", "url": None}
    monkeypatch.setattr(
        stream_cache, "start_prepare", lambda p: seen.append(("start", p)) or status
    )
    monkeypatch.setattr(stream_cache, "needs_prepare", lambda p: seen.append(("poll", p)) or status)
    return seen


def _hit(client, route, path, **params):
    """One request per serving route, so every refusal is checked on all of them."""
    if route == "file":
        return client.get(f"{API}/file", params={"path": path, **params})
    if route == "thumbnail":
        return client.get(f"{API}/thumbnail", params={"path": path, **params})
    if route == "prepare":
        return client.post(f"{API}/stream/prepare", json={"path": path, **params})
    return client.get(f"{API}/stream/prepare-status", params={"path": path, **params})


ROUTES = ["file", "thumbnail", "prepare", "status"]


# --- path escapes -------------------------------------------------------------------------


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize(
    "path",
    ["../outside.jpg", "sub/../../outside.jpg", "a.jpg\x00.png", "sub//x.jpg", "sub\\x.jpg"],
)
def test_a_malformed_path_is_a_400(obs, tree, streams, route, path):
    r = _hit(obs, route, path)
    assert r.status_code == 400
    assert SECRET not in r.content and streams == []


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize(
    "path",
    ["/etc/passwd", "%2e%2e/outside.jpg", "..%2foutside.jpg", "outside.jpg", "root-evil/x.jpg"],
)
def test_a_path_outside_the_catalogue_is_a_404(obs, tree, streams, route, path):
    r = _hit(obs, route, path)
    assert r.status_code == 404
    assert SECRET not in r.content and streams == []


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize("path", ["evil.jpg", "link.jpg", "inlink.jpg", ".hid/h.jpg"])
def test_a_crafted_entry_is_refused_at_serve_time(obs, tree, streams, route, path):
    """Sibling prefix, symlink out, symlink in and hidden folder: the catalogue says yes, the
    serve-time sandbox says no."""
    r = _hit(obs, route, path)
    assert r.status_code in (400, 403)
    assert SECRET not in r.content and streams == []


# --- not serveable ------------------------------------------------------------------------


@pytest.mark.parametrize("route", ROUTES)
def test_an_unknown_kind_is_a_415(obs, tree, streams, route):
    assert _hit(obs, route, "notes.txt").status_code == 415


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize("path", ["gone.jpg", "flagged2.jpg", "nope/none.jpg"])
def test_a_vanished_or_missing_file_is_a_plain_404(obs, tree, streams, route, path):
    r = _hit(obs, route, path)
    assert r.status_code == 404
    assert isinstance(r.json()["detail"], str)


def test_a_vanished_file_says_so(obs, tree):
    assert obs.get(f"{API}/file", params={"path": "gone.jpg"}).json() == {
        "detail": "That file is no longer there"
    }


def test_a_flagged_file_is_not_served_even_if_still_on_disk(obs, tree):
    assert (tree / "flagged.jpg").exists()
    assert obs.get(f"{API}/file", params={"path": "flagged.jpg"}).status_code == 404


def test_stream_prepare_refuses_non_video(obs, tree, streams):
    assert obs.post(f"{API}/stream/prepare", json={"path": "a.jpg"}).status_code == 415
    assert obs.post(f"{API}/stream/prepare", json={"path": "a.mp3"}).status_code == 415


# --- /file --------------------------------------------------------------------------------


def test_file_headers_and_safe_type(obs, tree):
    r = obs.get(f"{API}/file", params={"path": "a.jpg"})
    assert r.status_code == 200
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["content-disposition"].startswith("inline")
    assert r.headers["content-type"] == "image/jpeg"
    assert Image.open(io.BytesIO(r.content)).size == (40, 20)


def test_file_serves_a_range(obs, tree):
    r = obs.get(f"{API}/file", params={"path": "a.mp3"}, headers={"Range": "bytes=0-3"})
    assert r.status_code == 206
    assert r.content == b"0123"
    assert r.headers["content-range"] == "bytes 0-3/100"


def test_file_serves_a_nested_path(obs, tree):
    assert obs.get(f"{API}/file", params={"path": "sub/x.jpg"}).status_code == 200


def test_file_serves_an_nfd_name_through_disk_rel(obs, tree):
    nfc = unicodedata.normalize("NFC", "café.jpg")
    nfd = unicodedata.normalize("NFD", nfc)
    _jpeg(tree / nfd)
    obs.db.execute(insert(ObsEntry), [_row(nfc, disk_rel=nfd)])
    obs.db.commit()
    assert nfc != nfd
    assert obs.get(f"{API}/file", params={"path": nfc}).status_code == 200


def test_two_roots_serve_their_own_file(obs, tree, tmp_path):
    other = tmp_path / "media" / "other"
    other.mkdir()
    _jpeg(other / "a.jpg", size=(10, 10))
    roots.add_root(obs.db, str(other.resolve()))
    obs.db.execute(insert(ObsEntry), [_row("a.jpg", root_id=2)])
    obs.db.commit()
    first = obs.get(f"{API}/file", params={"path": "a.jpg"}).content
    second = obs.get(f"{API}/file", params={"path": "a.jpg", "root": 2}).content
    assert Image.open(io.BytesIO(first)).size == (40, 20)  # default = first root
    assert Image.open(io.BytesIO(second)).size == (10, 10)
    assert obs.get(f"{API}/file", params={"path": "a.jpg", "root": 99}).status_code == 404
    # a path catalogued only in root 1 is not served through root 2
    assert obs.get(f"{API}/file", params={"path": "rot.jpg", "root": 2}).status_code == 404


# --- /thumbnail ---------------------------------------------------------------------------


def _webp(r):
    assert r.headers["content-type"] == "image/webp"
    return Image.open(io.BytesIO(r.content))


def test_thumbnail_is_resized_and_cached(obs, tree):
    Image.new("RGB", (1000, 500), (1, 2, 3)).save(tree / "big.jpg")
    obs.db.execute(insert(ObsEntry), [_row("big.jpg")])
    obs.db.commit()
    r = obs.get(f"{API}/thumbnail", params={"path": "big.jpg", "size": 240})
    assert r.status_code == 200
    assert _webp(r).size == (240, 120)
    assert r.headers["cache-control"] == "private, max-age=86400"
    assert r.headers["etag"]
    again = obs.get(
        f"{API}/thumbnail",
        params={"path": "big.jpg", "size": 240},
        headers={"If-None-Match": r.headers["etag"]},
    )
    assert again.status_code == 304


def test_thumbnail_default_size_is_480(obs, tree):
    Image.new("RGB", (1000, 500), (1, 2, 3)).save(tree / "big.jpg")
    obs.db.execute(insert(ObsEntry), [_row("big.jpg")])
    obs.db.commit()
    assert _webp(obs.get(f"{API}/thumbnail", params={"path": "big.jpg"})).size == (480, 240)


def test_thumbnail_honours_exif_orientation(obs, tree):
    img = _webp(obs.get(f"{API}/thumbnail", params={"path": "rot.jpg"}))
    assert img.size == (20, 40)  # 40x20 stored, orientation 6 shows it upright


@pytest.mark.parametrize("size", [0, 100, 400, 5000, -1])
def test_thumbnail_size_must_be_one_of_the_set(obs, tree, size):
    r = obs.get(f"{API}/thumbnail", params={"path": "a.jpg", "size": size})
    assert r.status_code == 400


def test_thumbnail_size_that_is_not_a_number_is_422(obs, tree):
    assert obs.get(f"{API}/thumbnail", params={"path": "a.jpg", "size": "big"}).status_code == 422


def test_audio_has_no_thumbnail(obs, tree):
    r = obs.get(f"{API}/thumbnail", params={"path": "a.mp3"})
    assert r.status_code == 404
    assert "waveform" in r.json()["detail"].lower() or "no thumbnail" in r.json()["detail"].lower()


def test_cache_key_includes_root_and_size_and_mtime():
    base = of.cache_key(1, "a.jpg", 480, 5)
    assert base != of.cache_key(2, "a.jpg", 480, 5)
    assert base != of.cache_key(1, "a.jpg", 240, 5)
    assert base != of.cache_key(1, "a.jpg", 480, 6)
    assert base == of.cache_key(1, "a.jpg", 480, 5)


def test_same_path_in_two_roots_gets_two_cache_files(obs, tree, tmp_path):
    other = tmp_path / "media" / "other"
    other.mkdir()
    _jpeg(other / "a.jpg", size=(10, 10))
    roots.add_root(obs.db, str(other.resolve()))
    obs.db.execute(insert(ObsEntry), [_row("a.jpg", root_id=2)])
    obs.db.commit()
    a = _webp(obs.get(f"{API}/thumbnail", params={"path": "a.jpg"}))
    b = _webp(obs.get(f"{API}/thumbnail", params={"path": "a.jpg", "root": 2}))
    assert a.size == (40, 20) and b.size == (10, 10)
    assert len([n for n in os.listdir(of.THUMB_DIR) if n.endswith(".webp")]) == 2


# --- bad media ----------------------------------------------------------------------------


def _markers():
    return [n for n in os.listdir(of.THUMB_DIR) if n.endswith(".failed")]


def test_undecodable_image_gets_a_placeholder_and_one_decode_attempt(obs, tree, monkeypatch):
    calls = []
    real = of._render_image

    def spy(*a, **k):
        calls.append(a)
        return real(*a, **k)

    monkeypatch.setattr(of, "_render_image", spy)
    for _ in range(3):
        r = obs.get(f"{API}/thumbnail", params={"path": "bad.jpg"})
        assert r.status_code == 200
        assert r.headers["content-type"] == "image/png"
        assert r.headers["cache-control"] == "no-store"
        assert Image.open(io.BytesIO(r.content)).format == "PNG"
    assert len(calls) == 1
    assert len(_markers()) == 1


def test_zero_byte_video_gets_a_placeholder_and_one_ffmpeg_run(obs, tree, monkeypatch):
    calls = []

    def fake_frame(src, out, duration=None, width=320):
        calls.append(src)
        return False

    monkeypatch.setattr(of, "grab_frame", fake_frame)
    for _ in range(3):
        r = obs.get(f"{API}/thumbnail", params={"path": "v.mp4"})
        assert r.status_code == 200 and r.headers["content-type"] == "image/png"
        assert r.headers["cache-control"] == "no-store"
    assert len(calls) == 1
    assert len(_markers()) == 1


def test_video_poster_is_resized_from_the_frame(obs, tree, monkeypatch):
    seen = {}

    def fake_frame(src, out, duration=None, width=320):
        seen["width"] = width
        Image.new("RGB", (width, width // 2), (9, 9, 9)).save(out, "JPEG")
        return True

    monkeypatch.setattr(of, "grab_frame", fake_frame)
    (tree / "v.mp4").write_bytes(b"not empty")
    r = obs.get(f"{API}/thumbnail", params={"path": "v.mp4", "size": 960})
    assert seen["width"] == 960
    assert _webp(r).size == (960, 480)


def test_a_stale_marker_is_retried(obs, tree, monkeypatch):
    monkeypatch.setattr(of, "_render_image", lambda *a, **k: False)
    obs.get(f"{API}/thumbnail", params={"path": "bad.jpg"})
    marker = os.path.join(of.THUMB_DIR, _markers()[0])
    old = os.path.getmtime(marker) - of.FAILED_TTL - 10
    os.utime(marker, (old, old))
    calls = []
    monkeypatch.setattr(of, "_render_image", lambda *a, **k: calls.append(1) or False)
    obs.get(f"{API}/thumbnail", params={"path": "bad.jpg"})
    assert calls == [1]


def test_the_placeholder_is_deterministic(obs, tree):
    a = obs.get(f"{API}/thumbnail", params={"path": "bad.jpg"}).content
    b = obs.get(f"{API}/thumbnail", params={"path": "v.mp4"}).content
    assert a == b


# --- streams ------------------------------------------------------------------------------


def test_stream_prepare_passes_the_real_path_through(obs, tree, streams):
    (tree / "v.mp4").write_bytes(b"x")
    r = obs.post(f"{API}/stream/prepare", json={"path": "v.mp4"})
    assert r.status_code == 200 and r.json()["status"] == "running"
    r = obs.get(f"{API}/stream/prepare-status", params={"path": "v.mp4"})
    assert r.status_code == 200
    real = str((tree / "v.mp4").resolve())
    assert streams == [("start", real), ("poll", real)]


def test_stream_prepare_takes_the_root(obs, tree, streams, tmp_path):
    other = tmp_path / "media" / "other"
    other.mkdir()
    (other / "v.mp4").write_bytes(b"x")
    roots.add_root(obs.db, str(other.resolve()))
    obs.db.execute(insert(ObsEntry), [_row("v.mp4", "video", root_id=2)])
    obs.db.commit()
    obs.post(f"{API}/stream/prepare", json={"path": "v.mp4", "root": 2})
    assert streams == [("start", str((other / "v.mp4").resolve()))]


# --- auth ---------------------------------------------------------------------------------


@pytest.mark.parametrize("route", ROUTES)
def test_anonymous_is_refused(anon_client, route):
    assert _hit(anon_client, route, "a.jpg").status_code == 401
