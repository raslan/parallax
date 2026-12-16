import io
import os

import pytest
from PIL import Image

from app.services import scanner, thumbs
from tests.image_samples import make_exif


@pytest.fixture(autouse=True)
def root(tmp_path, monkeypatch):
    monkeypatch.setattr(thumbs, "ROOT", str(tmp_path / "thumbs"))
    return tmp_path / "thumbs"


def _photo(path, size=(1000, 500), orientation=None):
    img = Image.new("RGB", size, (200, 40, 40))
    if orientation:
        img.save(path, "JPEG", exif=make_exif(orientation).tobytes())
    else:
        img.save(path, "JPEG")
    return str(path)


def _frames(monkeypatch, ok=True):
    calls = []

    def frame(src, out, duration=None, width=320):
        calls.append((src, width))
        if not ok:
            return False
        Image.new("RGB", (width, width // 2), (9, 9, 9)).save(out, "JPEG")
        return True

    monkeypatch.setattr(scanner, "grab_frame", frame)
    return calls


def _size(path):
    with Image.open(path) as img:
        assert img.format == "WEBP"
        return img.size


def test_an_image_thumbnail_is_made_on_first_use_and_named_by_the_file_id(tmp_path, root):
    src = _photo(tmp_path / "a.jpg")

    out = thumbs.get("image", 7, src)

    assert out == str(root / "image" / "7.480.webp")
    assert _size(out) == (480, 240)
    assert not [n for n in os.listdir(root / "image") if ".tmp." in n or ".frame." in n]


def test_each_size_is_its_own_file(tmp_path, root):
    src = _photo(tmp_path / "a.jpg")

    thumbs.get("image", 7, src, 240)
    thumbs.get("image", 7, src, 960)

    assert sorted(os.listdir(root / "image")) == ["7.240.webp", "7.960.webp"]


def test_a_second_request_is_served_from_the_cache(tmp_path, monkeypatch):
    src = _photo(tmp_path / "a.jpg")
    first = thumbs.get("image", 7, src)
    monkeypatch.setattr(thumbs, "render_image", lambda *a: pytest.fail("made twice"))

    assert thumbs.get("image", 7, src) == first


def test_exif_orientation_is_applied(tmp_path):
    src = _photo(tmp_path / "r.jpg", size=(40, 20), orientation=6)

    assert _size(thumbs.get("image", 1, src)) == (20, 40)


def test_a_video_thumbnail_is_resized_from_a_frame_of_the_requested_width(tmp_path, monkeypatch):
    calls = _frames(monkeypatch)
    video = tmp_path / "v.mp4"
    video.write_bytes(b"x")

    out = thumbs.get("video", 3, str(video), 960)

    assert calls == [(str(video), 960)]
    assert _size(out) == (960, 480)


def test_a_file_that_cannot_be_decoded_is_tried_once_until_forgotten(tmp_path, monkeypatch):
    calls = _frames(monkeypatch, ok=False)
    video = tmp_path / "v.mp4"
    video.write_bytes(b"x")

    assert thumbs.get("video", 3, str(video)) is None
    assert thumbs.get("video", 3, str(video)) is None
    assert len(calls) == 1
    assert os.path.exists(thumbs.path_of("video", 3) + ".failed")

    thumbs.forget_failure("video", 3)
    assert thumbs.get("video", 3, str(video)) is None
    assert len(calls) == 2


def test_a_stale_failure_marker_is_tried_again(tmp_path, monkeypatch):
    calls = _frames(monkeypatch, ok=False)
    video = tmp_path / "v.mp4"
    video.write_bytes(b"x")
    thumbs.get("video", 3, str(video))
    marker = thumbs.path_of("video", 3) + ".failed"
    old = os.path.getmtime(marker) - thumbs.FAILED_TTL - 10
    os.utime(marker, (old, old))

    thumbs.get("video", 3, str(video))

    assert len(calls) == 2


def test_a_file_that_changed_gets_a_new_thumbnail(tmp_path):
    src = _photo(tmp_path / "a.jpg", size=(1000, 500))
    out = thumbs.get("image", 7, src)
    old = os.path.getmtime(out) - 100
    os.utime(out, (old, old))
    _photo(tmp_path / "a.jpg", size=(500, 1000))

    assert _size(thumbs.get("image", 7, src)) == (240, 480)


def test_a_file_rewritten_with_its_old_modified_time_gets_a_new_thumbnail(tmp_path):
    src = _photo(tmp_path / "a.jpg", size=(1000, 500))
    out = thumbs.get("image", 7, src)
    stamp = os.path.getmtime(src)
    old = os.path.getmtime(out) - 100
    os.utime(out, (old, old))
    _photo(tmp_path / "a.jpg", size=(500, 1000))
    os.utime(src, (stamp - 1000, stamp - 1000))  # what Compress and Toolbox do after a rewrite

    assert _size(thumbs.get("image", 7, src)) == (240, 480)


def test_drop_removes_every_size_and_marker_of_one_file_only(tmp_path):
    src = _photo(tmp_path / "a.jpg")
    for size in thumbs.SIZES:
        thumbs.get("image", 7, src, size)
    thumbs.get("image", 8, src)
    open(thumbs.path_of("image", 7, 240) + ".failed", "w").close()

    thumbs.drop("image", 7)

    assert os.listdir(thumbs.folder("image")) == ["8.480.webp"]


def test_present_lists_the_ids_that_have_the_default_size(tmp_path):
    src = _photo(tmp_path / "a.jpg")
    thumbs.get("image", 7, src)
    thumbs.get("image", 8, src, 240)
    thumbs.get("image", 9, src)
    open(thumbs.path_of("image", 9) + ".failed", "w").close()

    assert thumbs.present("image") == {7, 9}
    assert thumbs.present("video") == set()


def test_sweep_orphans_keeps_live_ids_and_removes_the_rest(tmp_path):
    src = _photo(tmp_path / "a.jpg")
    for file_id in (1, 2):
        thumbs.get("image", file_id, src)
    leftover = os.path.join(thumbs.folder("image"), "1.480.webp.12.tmp.webp")
    open(leftover, "wb").close()

    assert thumbs.sweep_orphans("image", {1}) == 2
    assert os.listdir(thumbs.folder("image")) == ["1.480.webp"]
    assert thumbs.sweep_orphans("video", {1}) == 0


def test_clear_all_counts_and_removes_everything(tmp_path):
    src = _photo(tmp_path / "a.jpg")
    thumbs.get("image", 1, src)
    thumbs.get("image", 1, src, 240)

    assert thumbs.clear_all() == 2
    assert thumbs.present("image") == set()
    assert thumbs.clear_all() == 0


def test_a_png_in_memory_is_not_a_thumbnail_source(tmp_path):
    bad = tmp_path / "bad.png"
    buf = io.BytesIO()
    buf.write(b"not an image")
    bad.write_bytes(buf.getvalue())

    assert thumbs.get("image", 5, str(bad)) is None


def test_the_start_up_sweep_drops_thumbnails_of_rows_that_are_gone(db, tmp_path, monkeypatch):
    from app import main
    from app.models.file import File
    from app.models.library import Library

    lib = Library(name="L", path=str(tmp_path))
    db.add(lib)
    db.flush()
    live = File(library_id=lib.id, path=str(tmp_path / "v.mp4"), filename="v.mp4")
    db.add(live)
    db.commit()
    monkeypatch.setattr("app.database.SessionLocal", lambda: db)
    folder = thumbs.folder("video")
    os.makedirs(folder)
    for name in (
        f"{live.id}.480.webp",
        f"{live.id}.480.webp.failed",
        "99999.480.webp",
        "99999.480.webp.failed",
        "99999.480.webp.12.tmp.webp",
        "readme.txt",
    ):
        open(os.path.join(folder, name), "wb").close()

    main._sweep_orphaned_thumbnails()

    assert sorted(os.listdir(folder)) == sorted(
        [f"{live.id}.480.webp", f"{live.id}.480.webp.failed", "readme.txt"]
    )
