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
from app.services import observatory_cache as oc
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
    monkeypatch.setattr(of, "AUDIO_DIR", str(tmp_path / "audio"))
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
        stream_cache, "start_prepare", lambda p, *_: seen.append(("start", p)) or status
    )
    monkeypatch.setattr(
        stream_cache, "needs_prepare", lambda p, *_: seen.append(("poll", p)) or status
    )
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
    for root_id in (1, 2):  # two libraries never share a cache folder
        folder = oc.thumb_dir(root_id)
        assert len([n for n in os.listdir(folder) if n.endswith(".webp")]) == 1
    assert not [n for n in os.listdir(of.THUMB_DIR) if n.endswith(".webp")]


def test_a_converted_mp3_lands_in_its_librarys_audio_folder(obs, tree, converter):
    _add_audio(obs, tree, "old.wma")
    assert obs.get(f"{API}/file", params={"path": "old.wma"}).status_code == 200
    assert [n for n in os.listdir(oc.audio_dir(1)) if n.endswith(".mp3")]
    assert not [n for n in os.listdir(of.AUDIO_DIR) if n.endswith(".mp3")]


# --- bad media ----------------------------------------------------------------------------


def _markers():
    return [n for n in os.listdir(oc.thumb_dir(1)) if n.endswith(".failed")]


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
    marker = os.path.join(oc.thumb_dir(1), _markers()[0])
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


# --- audio a browser cannot play -----------------------------------------------------------


def _add_audio(obs, tree, name, data=b"wma-bytes"):
    (tree / name).write_bytes(data)
    obs.db.execute(insert(ObsEntry), [_row(name, "audio")])
    obs.db.commit()


@pytest.fixture
def converter(monkeypatch):
    """A fake ffmpeg: writes the 'mp3' and records each source it was asked to convert."""
    seen = []

    def fake(src, tmp):
        seen.append(src)
        with open(tmp, "wb") as fh:
            fh.write(b"ID3-mp3-bytes" * 10)
        return True

    monkeypatch.setattr(of, "convert_to_mp3", fake)
    return seen


def test_audio_a_browser_cannot_play_is_sent_as_an_mp3_copy(obs, tree, converter):
    _add_audio(obs, tree, "old.wma")
    r = obs.get(f"{API}/file", params={"path": "old.wma"})
    assert r.status_code == 200
    assert r.headers["content-type"] == "audio/mpeg"
    assert r.content == b"ID3-mp3-bytes" * 10
    assert (
        r.headers["cache-control"] == "no-store"
        and r.headers["x-content-type-options"] == "nosniff"
    )


def test_the_mp3_copy_is_made_once_and_serves_a_range(obs, tree, converter):
    _add_audio(obs, tree, "old.wma")
    obs.get(f"{API}/file", params={"path": "old.wma"})
    r = obs.get(f"{API}/file", params={"path": "old.wma"}, headers={"Range": "bytes=0-2"})
    assert r.status_code == 206 and r.content == b"ID3"
    assert len(converter) == 1  # the player can seek because the copy is a real file


def test_a_changed_file_gets_a_new_mp3_copy(obs, tree, converter):
    _add_audio(obs, tree, "old.wma")
    obs.get(f"{API}/file", params={"path": "old.wma"})
    obs.db.execute(ObsEntry.__table__.update().where(ObsEntry.rel_path == "old.wma").values(size=2))
    st = os.stat(tree / "old.wma")
    os.utime(tree / "old.wma", ns=(st.st_atime_ns, st.st_mtime_ns + 5_000_000_000))
    obs.get(f"{API}/file", params={"path": "old.wma"})
    assert len(converter) == 2


def test_audio_that_will_not_convert_is_a_422_and_is_not_retried(obs, tree, monkeypatch):
    _add_audio(obs, tree, "broken.wma")
    calls = []
    monkeypatch.setattr(of, "convert_to_mp3", lambda src, tmp: calls.append(src) and False)
    for _ in range(2):
        r = obs.get(f"{API}/file", params={"path": "broken.wma"})
        assert r.status_code == 422
    assert len(calls) == 1  # a failed marker stops the retries


def test_audio_browsers_play_is_not_converted(obs, tree, converter):
    r = obs.get(f"{API}/file", params={"path": "a.mp3"})
    assert r.status_code == 200 and r.headers["content-type"] == "audio/mpeg"
    assert r.content == b"0123456789" * 10 and converter == []


def test_a_copy_swept_away_before_it_is_opened_is_made_again(obs, tree, monkeypatch):
    _add_audio(obs, tree, "old.wma")
    made = []
    real = of.get_or_create

    def sweeping(out, generate, **kw):
        path = real(out, generate, **kw)
        if not made:  # the first answer's file vanishes, as a size sweep could cause
            os.remove(path)
        made.append(path)
        return path

    monkeypatch.setattr(of, "get_or_create", sweeping)

    def fake(src, tmp):
        with open(tmp, "wb") as fh:
            fh.write(b"ID3-mp3")
        return True

    monkeypatch.setattr(of, "convert_to_mp3", fake)
    r = obs.get(f"{API}/file", params={"path": "old.wma"})
    assert r.status_code == 200 and r.content == b"ID3-mp3" and len(made) == 2


@pytest.mark.parametrize(
    ("name", "mime"),
    [
        ("a.wma", "audio/x-ms-wma"),
        ("a.aiff", "audio/aiff"),
        ("v.ogv", "video/ogg"),
        ("v.3gp", "video/3gpp"),
    ],
)
def test_every_catalogued_format_has_a_content_type(name, mime):
    assert of.MIME_TYPES[os.path.splitext(name)[1]] == mime


def test_every_scanned_media_extension_has_a_content_type():
    from app.services.audio_scanner import AUDIO_EXTENSIONS
    from app.services.image_scanner import SUPPORTED_EXTENSIONS
    from app.services.scanner import VIDEO_EXTENSIONS

    missing = {
        e
        for e in AUDIO_EXTENSIONS | VIDEO_EXTENSIONS | SUPPORTED_EXTENSIONS
        if e not in of.MIME_TYPES and e not in {".heic", ".heif"}  # HEIC is sent as a JPEG copy
    }
    assert missing == set()


# --- trimming the caches -------------------------------------------------------------------


def test_the_thumbnail_pattern_matches_only_our_own_files():
    key = "a" * 40
    for name in (f"{key}.webp", f"{key}.webp.failed", f"{key}.12.tmp.webp", f"{key}.12.frame.jpg"):
        assert of.THUMB_NAME.fullmatch(name), name
    for name in (f"{key}.mp3", "notes.txt", f"{key}.webp.bak", "short.webp"):
        assert not of.THUMB_NAME.fullmatch(name), name
    assert of.AUDIO_NAME.fullmatch(f"{key}.mp3") and not of.AUDIO_NAME.fullmatch(f"{key}.webp")


def test_old_thumbnails_and_failed_markers_are_trimmed_but_audio_copies_are_left(obs, tree):
    from app.services import thumbnail_common as tc

    obs.get(f"{API}/thumbnail", params={"path": "a.jpg"})
    thumbs = oc.thumb_dir(1)
    fresh = [n for n in os.listdir(thumbs) if n.endswith(".webp")][0]
    old = os.path.join(thumbs, "b" * 40 + ".webp")
    old_marker = os.path.join(thumbs, "c" * 40 + ".webp.failed")
    for p in (old, old_marker):
        open(p, "wb").close()
        os.utime(p, (1, 1))
    os.makedirs(oc.audio_dir(1))
    audio = os.path.join(oc.audio_dir(1), "d" * 40 + ".mp3")
    open(audio, "wb").close()
    os.utime(audio, (1, 1))
    assert tc.evict(thumbs, of.THUMB_NAME) == 2
    assert not os.path.exists(old) and not os.path.exists(old_marker)
    assert os.path.exists(os.path.join(thumbs, fresh)) and os.path.exists(audio)


def test_a_thumbnail_request_starts_a_throttled_sweep(obs, tree, monkeypatch):
    starts = []
    monkeypatch.setattr(
        of, "start_sweep_if_due", lambda state, d, pattern, **kw: starts.append((d, pattern))
    )
    obs.get(f"{API}/thumbnail", params={"path": "a.jpg"})
    assert starts == [(oc.thumb_dir(1), of.THUMB_NAME)]


def test_converting_audio_starts_a_sweep_with_the_larger_audio_cap(
    obs, tree, converter, monkeypatch
):
    _add_audio(obs, tree, "old.wma")
    seen = []
    monkeypatch.setattr(of, "start_sweep_if_due", lambda state, d, p, **kw: seen.append((d, kw)))
    obs.get(f"{API}/file", params={"path": "old.wma"})
    assert seen == [(oc.audio_dir(1), {"max_bytes": of.AUDIO_MAX_BYTES})]


SRT = "1\n00:00:01,000 --> 00:00:02,000\nHello\n"


def _subs(tree):
    (tree / "v.srt").write_text(SRT)
    (tree / "v.en.srt").write_text(SRT)
    (tree / "v.fr.hi.vtt").write_text("WEBVTT\n\n00:01.000 --> 00:02.000\nSalut\n")
    (tree / "v.mp4.original.srt").write_text(SRT)  # a sync backup, never a track
    (tree / "vv.srt").write_text(SRT)  # another video's name
    (tree / "sub" / "v.de.srt").write_text(SRT)


def test_a_video_lists_the_subtitles_beside_it(obs, tree):
    _subs(tree)
    res = obs.get(f"{API}/subtitle-tracks", params={"path": "v.mp4"})
    assert res.status_code == 200
    tracks = res.json()
    langs = sorted(t["lang"] for t in tracks)
    assert langs == ["de", "en", "fr", "und"]
    fr = next(t for t in tracks if t["lang"] == "fr")
    assert fr["hearingImpaired"] is True
    assert all(
        t["url"].startswith("/api/observatory/subtitle?path=v.mp4&root=1&sub=") for t in tracks
    )


def test_a_listed_subtitle_is_served_as_webvtt(obs, tree):
    _subs(tree)
    for t in obs.get(f"{API}/subtitle-tracks", params={"path": "v.mp4"}).json():
        res = obs.get(t["url"])
        assert res.status_code == 200
        assert res.headers["content-type"].startswith("text/vtt")
        assert res.text.startswith("WEBVTT")
        assert res.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize(
    "sub", ["../notes.txt", "notes.txt", "vv.srt", "v.mp4.original.srt", "/etc/passwd"]
)
def test_only_the_videos_own_tracks_are_served(obs, tree, sub):
    _subs(tree)
    res = obs.get(f"{API}/subtitle", params={"path": "v.mp4", "sub": sub})
    assert res.status_code == 404


def test_a_subtitle_link_pointing_outside_the_folder_is_left_out(obs, tree, tmp_path):
    outside = tmp_path / "media" / "secret.srt"
    outside.write_text(SRT)
    (tree / "v.es.srt").symlink_to(outside)
    assert obs.get(f"{API}/subtitle-tracks", params={"path": "v.mp4"}).json() == []
    assert (
        obs.get(f"{API}/subtitle", params={"path": "v.mp4", "sub": "v.es.srt"}).status_code == 404
    )


def test_subtitles_are_only_for_listed_videos(obs, tree):
    _subs(tree)
    assert obs.get(f"{API}/subtitle-tracks", params={"path": "a.jpg"}).status_code == 415
    assert obs.get(f"{API}/subtitle-tracks", params={"path": "nope.mp4"}).status_code == 404
    assert obs.get(f"{API}/subtitle-tracks", params={"path": "../x.mp4"}).status_code == 400


def test_hidden_folders_and_unplayable_formats_are_not_offered(obs, tree):
    (tree / ".trash").mkdir()
    (tree / ".trash" / "v.en.srt").write_text(SRT)  # Observatory never looks in hidden folders
    (tree / "v.ja.ass").write_text("[Script Info]\n")  # cannot convert: would show blank captions
    (tree / "v.fr.srt").write_text(SRT)
    tracks = obs.get(f"{API}/subtitle-tracks", params={"path": "v.mp4"}).json()
    assert [t["lang"] for t in tracks] == ["fr"]
    served = obs.get(f"{API}/subtitle", params={"path": "v.mp4", "sub": ".trash/v.en.srt"})
    assert served.status_code == 404


def test_the_subtitle_search_stops_a_few_folders_down(obs, tree):
    deep = tree / "sub" / "a" / "b" / "c"
    deep.mkdir(parents=True)
    (deep / "v.en.srt").write_text(SRT)  # four folders below the video: out of reach
    near = tree / "sub" / "a"
    (near / "v.fr.srt").write_text(SRT)
    langs = [t["lang"] for t in obs.get(f"{API}/subtitle-tracks", params={"path": "v.mp4"}).json()]
    assert langs == ["fr"]
