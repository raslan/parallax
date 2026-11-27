"""Observatory folder covers and the dominant colour. Real tiny images in tmp folders, a private
observatory database and thumbnail cache; ffmpeg is faked."""

import colorsys
import io
import re

import pytest
from PIL import Image
from sqlalchemy import insert
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.models.observatory import ObsEntry, ObsFolderColor, ObsFolderCover
from app.observatory_db import get_obs_db
from app.services import observatory_cover as cover
from app.services import observatory_files as of
from app.services import observatory_roots as roots
from app.services.observatory_keys import name_key

API = "/api/observatory"
HEX = re.compile(r"^#[0-9a-f]{6}$")


def _rgb(hexcolor):
    return tuple(int(hexcolor[i : i + 2], 16) for i in (1, 3, 5))


def _save(path, color, size=(40, 30), fmt="PNG"):
    Image.new("RGB", size, color).save(path, fmt)


# --- dominant_color -----------------------------------------------------------------------


def test_a_solid_red_image_gives_red(tmp_path):
    _save(tmp_path / "r.png", (230, 20, 20))
    r, g, b = _rgb(cover.dominant_color(str(tmp_path / "r.png")))
    assert r > 200 and g < 60 and b < 60


@pytest.mark.parametrize("color", [(255, 255, 255), (0, 0, 0), (128, 128, 128)])
def test_white_black_and_grey_give_their_grey(tmp_path, color):
    _save(tmp_path / "g.png", color)
    got = cover.dominant_color(str(tmp_path / "g.png"))
    assert HEX.match(got)
    assert all(abs(c - color[0]) <= 4 for c in _rgb(got))


def _two(path, big, small, small_share):
    img = Image.new("RGB", (100, 100), big)
    h = int(100 * small_share)
    img.paste(Image.new("RGB", (100, h), small), (0, 0))
    img.save(path)


def test_a_vivid_cluster_with_a_real_share_beats_a_bigger_grey(tmp_path):
    _two(tmp_path / "a.png", (110, 110, 110), (20, 60, 220), 0.3)  # 30% blue, 70% grey
    r, g, b = _rgb(cover.dominant_color(str(tmp_path / "a.png")))
    assert b > 180 and r < 80


def test_a_vivid_sliver_below_the_share_loses_to_the_grey(tmp_path):
    _two(tmp_path / "b.png", (110, 110, 110), (20, 60, 220), 0.05)  # 5% blue
    r, g, b = _rgb(cover.dominant_color(str(tmp_path / "b.png")))
    assert abs(r - g) < 20 and abs(g - b) < 20


def test_the_most_populated_vivid_cluster_wins(tmp_path):
    _two(tmp_path / "c.png", (30, 200, 40), (220, 30, 30), 0.3)  # 70% green, 30% red
    r, g, b = _rgb(cover.dominant_color(str(tmp_path / "c.png")))
    assert g > 150 and r < 80


def test_it_is_deterministic(tmp_path):
    _two(tmp_path / "d.png", (30, 200, 40), (220, 30, 30), 0.4)
    p = str(tmp_path / "d.png")
    assert cover.dominant_color(p) == cover.dominant_color(p)


def test_the_colour_is_a_valid_hex_even_for_a_bright_pastel(tmp_path):
    _save(tmp_path / "p.png", (250, 200, 200))
    got = cover.dominant_color(str(tmp_path / "p.png"))
    assert HEX.match(got)
    h, s, v = colorsys.rgb_to_hsv(*(c / 255 for c in _rgb(got)))
    assert h < 0.1 or h > 0.9  # still reddish


def test_unreadable_images_give_none(tmp_path):
    (tmp_path / "zero.png").write_bytes(b"")
    (tmp_path / "junk.png").write_bytes(b"not an image at all" * 20)
    buf = io.BytesIO()
    noise = Image.effect_noise((200, 200), 80).convert("RGB")
    noise.save(buf, "JPEG")
    (tmp_path / "cut.jpg").write_bytes(buf.getvalue()[: len(buf.getvalue()) // 2])
    for name in ("zero.png", "junk.png", "cut.jpg", "missing.png"):
        assert cover.dominant_color(str(tmp_path / name)) is None


def test_a_decompression_bomb_gives_none(tmp_path, monkeypatch):
    _save(tmp_path / "big.png", (10, 200, 10), size=(200, 200))
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 100)
    assert cover.dominant_color(str(tmp_path / "big.png")) is None


# --- the routes ---------------------------------------------------------------------------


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
    client.db = obs_db
    client.calls = calls = []
    real = cover.dominant_color
    monkeypatch.setattr(cover, "dominant_color", lambda p: calls.append(p) or real(p))
    yield client


def _row(rel, kind="image", root_id=1, mtime=1.0, size=10, **kw):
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
        missing=False,
        **kw,
    )


@pytest.fixture
def media(obs, tmp_path):
    """root/ with trip/{a.png red, b.png green, c.mp4}, vids/v.mp4, bad/x.jpg (corrupt)."""
    root = tmp_path / "root"
    for d in ("trip", "vids", "bad"):
        (root / d).mkdir(parents=True)
    _save(root / "trip" / "a.png", (230, 20, 20))
    _save(root / "trip" / "b.png", (20, 200, 30))
    (root / "trip" / "c.mp4").write_bytes(b"v")
    (root / "vids" / "v.mp4").write_bytes(b"v")
    (root / "bad" / "x.jpg").write_bytes(b"")
    roots.add_root(obs.db, str(root.resolve()))
    rows = [
        _row("trip/a.png"),
        _row("trip/b.png"),
        _row("trip/c.mp4", "video"),
        _row("vids/v.mp4", "video"),
        _row("bad/x.jpg"),
    ]
    obs.db.execute(insert(ObsEntry), rows)
    obs.db.commit()
    return root


def _grab_blue(monkeypatch):
    def fake(src, out, width=0):
        _save(out, (20, 40, 230), fmt="JPEG")
        return True

    monkeypatch.setattr(of, "grab_frame", fake)


def _view(obs, path):
    return obs.get(f"{API}/folder", params={"path": path}).json()


def _put(obs, folder, path):
    return obs.put(f"{API}/covers", json={"folder": folder, "path": path})


def test_choosing_a_cover_stores_and_shows_its_colour(obs, media):
    r = _put(obs, "trip", "trip/a.png")
    assert r.status_code == 200
    red = _rgb(r.json()["color"])
    assert red[0] > 200 and red[1] < 60
    assert _view(obs, "trip")["folder"]["color"] == r.json()["color"]
    assert obs.db.get(ObsFolderCover, (1, "trip")).color == r.json()["color"]


def test_choosing_another_cover_changes_the_colour(obs, media):
    first = _put(obs, "trip", "trip/a.png").json()["color"]
    second = _put(obs, "trip", "trip/b.png").json()["color"]
    assert first != second and _rgb(second)[1] > 150


def test_a_video_cover_uses_its_poster_frame(obs, media, monkeypatch):
    _grab_blue(monkeypatch)
    r = _put(obs, "vids", "vids/v.mp4")
    assert _rgb(r.json()["color"])[2] > 180


def test_a_corrupt_cover_still_saves_with_no_colour(obs, media):
    r = _put(obs, "bad", "bad/x.jpg")
    assert r.status_code == 200
    assert r.json()["cover"] == "bad/x.jpg" and r.json()["color"] is None


def test_a_vanished_cover_file_still_saves_with_no_colour(obs, media):
    (media / "trip" / "b.png").unlink()
    r = _put(obs, "trip", "trip/b.png")
    assert r.status_code == 200 and r.json()["color"] is None


# --- the automatic cover and its colour ---------------------------------------------------


def test_the_auto_cover_is_the_newest_photo_or_video_inside(obs, media):
    obs.db.query(ObsEntry).filter_by(rel_path="trip/c.mp4").update({"mtime": 5.0})
    obs.db.commit()
    v = _view(obs, "")
    by = {f["relPath"]: f for f in v["subfolders"]}
    assert by["trip"]["cover"] == "trip/c.mp4"  # the newest file, whatever its kind
    assert by["vids"]["cover"] == "vids/v.mp4"
    assert v["folder"]["cover"] == "trip/c.mp4"  # a folder with no files of its own, too


def test_equally_new_files_fall_back_to_the_first_by_path(obs, media):
    assert _view(obs, "trip")["folder"]["cover"] == "trip/a.png"


def test_capture_time_beats_a_newer_modified_time(obs, media):
    obs.db.query(ObsEntry).filter_by(rel_path="trip/b.png").update({"taken_at": 900.0})
    obs.db.query(ObsEntry).filter_by(rel_path="trip/a.png").update({"mtime": 500.0})
    obs.db.commit()
    assert _view(obs, "trip")["folder"]["cover"] == "trip/b.png"


def test_the_glow_colour_comes_from_the_picture_the_card_shows(obs, media):
    # The newest file is the green b.png, though a.png sorts first by name: the colour is green.
    obs.db.query(ObsEntry).filter_by(rel_path="trip/b.png").update({"mtime": 50.0})
    obs.db.commit()
    f = _view(obs, "trip")["folder"]
    assert f["cover"] == "trip/b.png" and _rgb(f["color"])[1] > 150
    assert obs.db.get(ObsFolderColor, (1, "trip")).cover_rel_path == "trip/b.png"
    # A file deep inside a subfolder is what the parent shows, so the parent's colour is its.
    root = _view(obs, "")["folder"]
    assert root["cover"] == "trip/b.png" and _rgb(root["color"])[1] > 150


def test_the_auto_cover_skips_missing_and_paired_clips(obs, media):
    obs.db.query(ObsEntry).filter_by(rel_path="trip/a.png").update({"missing": True})
    obs.db.query(ObsEntry).filter_by(rel_path="trip/b.png").update({"live_of": "trip/x.heic"})
    obs.db.commit()
    assert _view(obs, "trip")["folder"]["cover"] == "trip/c.mp4"


def test_a_user_cover_beats_the_auto_cover_and_its_colour_wins(obs, media):
    _put(obs, "trip", "trip/b.png")
    f = _view(obs, "trip")["folder"]
    assert f["cover"] == "trip/b.png" and _rgb(f["color"])[1] > 150
    assert not obs.calls[1:]  # only the choice itself decoded; the view did not
    assert obs.db.query(ObsFolderColor).count() == 0


def test_the_auto_colour_is_filled_once_and_then_cached(obs, media):
    first = _view(obs, "trip")["folder"]
    assert _rgb(first["color"])[0] > 200  # a.png is red
    assert len(obs.calls) == 1
    again = _view(obs, "trip")["folder"]
    assert again["color"] == first["color"] and len(obs.calls) == 1
    row = obs.db.get(ObsFolderColor, (1, "trip"))
    assert row.cover_rel_path == "trip/a.png" and row.color == first["color"]


def test_a_changed_cover_file_recomputes_the_colour(obs, media):
    _view(obs, "trip")
    _save(media / "trip" / "a.png", (20, 30, 220))
    obs.db.query(ObsEntry).filter_by(rel_path="trip/a.png").update({"mtime": 99.0})
    obs.db.commit()
    stale = _view(obs, "trip")["folder"]
    assert len(obs.calls) == 2
    assert _rgb(stale["color"])[2] > 180


def test_a_new_auto_cover_entry_recomputes_the_colour(obs, media):
    _view(obs, "trip")
    obs.db.query(ObsEntry).filter_by(rel_path="trip/a.png").update({"missing": True})
    obs.db.commit()
    f = _view(obs, "trip")["folder"]
    assert f["cover"] == "trip/b.png" and _rgb(f["color"])[1] > 150


def test_a_listing_decodes_at_most_one_folder(obs, media, monkeypatch):
    tried = []
    real = cover.entry_color
    monkeypatch.setattr(cover, "entry_color", lambda *a: tried.append(a) or real(*a))
    v = _view(obs, "")  # three subfolders, none cached: only the opened folder is decoded
    assert len(tried) == 1
    assert {f["relPath"] for f in v["subfolders"]} == {"trip", "vids", "bad"}


def test_a_corrupt_auto_cover_is_cached_as_no_colour(obs, media, monkeypatch):
    tried = []
    real = cover.entry_color
    monkeypatch.setattr(cover, "entry_color", lambda *a: tried.append(a) or real(*a))
    assert _view(obs, "bad")["folder"]["color"] is None
    assert _view(obs, "bad")["folder"]["color"] is None
    assert len(tried) == 1  # not tried again until the file changes
    assert obs.db.get(ObsFolderColor, (1, "bad")).color is None


def test_colours_are_cached_per_root(obs, media, tmp_path):
    other = tmp_path / "other"
    (other / "trip").mkdir(parents=True)
    _save(other / "trip" / "a.png", (20, 30, 220))
    roots.add_root(obs.db, str(other.resolve()))
    obs.db.execute(insert(ObsEntry), [_row("trip/a.png", root_id=2)])
    obs.db.commit()
    one = obs.get(f"{API}/folder", params={"path": "trip", "root": 1}).json()["folder"]
    two = obs.get(f"{API}/folder", params={"path": "trip", "root": 2}).json()["folder"]
    assert _rgb(one["color"])[0] > 200 and _rgb(two["color"])[2] > 180


# --- the scan fill ------------------------------------------------------------------------


def test_the_scan_fills_new_folders_within_its_budget(obs, media):
    done = cover.fill_colors(obs.db, 1, lambda: False, budget=2)
    assert done == 2 and obs.db.query(ObsFolderColor).count() == 2
    assert cover.fill_colors(obs.db, 1, lambda: False, budget=10) == 2  # only the rest
    assert cover.fill_colors(obs.db, 1, lambda: False, budget=10) == 0  # all cached


def test_the_scan_fill_honours_cancel(obs, media):
    seen = iter([False, True, True, True])
    done = cover.fill_colors(obs.db, 1, lambda: next(seen), budget=10)
    assert done == 1


def test_the_scan_fill_skips_user_covered_folders_and_survives_bad_images(obs, media):
    _put(obs, "trip", "trip/a.png")
    cover.fill_colors(obs.db, 1, lambda: False, budget=10)
    rows = {r.folder: r.color for r in obs.db.query(ObsFolderColor)}
    assert set(rows) == {"", "vids", "bad"} and rows["bad"] is None


def test_an_existing_database_gets_the_colour_table_without_losing_user_data(obs_db):
    from sqlalchemy import inspect

    from app.observatory_db import init_observatory_db

    engine = obs_db.get_bind()
    roots.add_root(obs_db, "/somewhere")
    obs_db.add(ObsFolderCover(root_id=1, folder="a", cover_rel_path="a/x.jpg", color="#112233"))
    obs_db.commit()
    with engine.begin() as conn:
        conn.exec_driver_sql("DROP TABLE obs_folder_color")
    assert init_observatory_db(engine)
    assert "obs_folder_color" in inspect(engine).get_table_names()
    obs_db.expire_all()
    assert obs_db.get(ObsFolderCover, (1, "a")).color == "#112233"


def test_cover_picked_says_whether_the_user_chose_it(obs, media):
    assert _view(obs, "trip")["folder"]["coverPicked"] is False
    assert _view(obs, "")["subfolders"][0]["coverPicked"] is False
    r = _put(obs, "trip", "trip/b.png").json()
    assert r["coverPicked"] is True and r["cover"] == "trip/b.png"
    cleared = _put(obs, "trip", None).json()
    assert cleared["coverPicked"] is False and cleared["cover"] == "trip/a.png"


def test_clearing_a_cover_returns_the_automatic_colour_at_once(obs, media):
    _put(obs, "trip", "trip/b.png")
    cleared = _put(obs, "trip", None).json()
    assert _rgb(cleared["color"])[0] > 200  # a.png is red


def test_no_pixel_cap_means_no_limit(tmp_path, monkeypatch):
    _save(tmp_path / "r.png", (230, 20, 20))
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", None)
    assert cover.dominant_color(str(tmp_path / "r.png")) is not None
