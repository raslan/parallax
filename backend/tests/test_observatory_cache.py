"""Observatory's per-library cache folders: layout, removal and the start-up sweep."""

import os

import pytest

from app.services import observatory_cache as oc
from app.services import observatory_files as of

KEY = "a" * 40


@pytest.fixture
def bases(tmp_path, monkeypatch):
    thumbs, audio = tmp_path / "thumbs", tmp_path / "audio"
    monkeypatch.setattr(of, "THUMB_DIR", str(thumbs))
    monkeypatch.setattr(of, "AUDIO_DIR", str(audio))
    return thumbs, audio


def _touch(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as fh:
        fh.write(b"x")
    return path


def test_each_library_gets_its_own_folders_under_the_base(bases):
    thumbs, audio = bases
    assert oc.thumb_dir(1) == os.path.join(str(thumbs), "1")
    assert oc.audio_dir(1) == os.path.join(str(audio), "1")
    assert oc.thumb_dir(1) != oc.thumb_dir(2) and oc.audio_dir(1) != oc.audio_dir(2)


def test_remove_library_cache_deletes_both_folders_and_only_that_library(bases):
    _touch(os.path.join(oc.thumb_dir(1), f"{KEY}.webp"))
    _touch(os.path.join(oc.audio_dir(1), f"{KEY}.mp3"))
    keep = _touch(os.path.join(oc.thumb_dir(2), f"{KEY}.webp"))
    oc.remove_library_cache(1)
    assert not os.path.exists(oc.thumb_dir(1)) and not os.path.exists(oc.audio_dir(1))
    assert os.path.exists(keep)


def test_remove_library_cache_tolerates_a_missing_folder(bases):
    oc.remove_library_cache(7)


def test_remove_library_cache_tolerates_a_file_vanishing_mid_delete(bases, monkeypatch):
    path = _touch(os.path.join(oc.thumb_dir(1), f"{KEY}.webp"))
    real_count = oc._count_files

    def count_then_vanish(folder):
        n = real_count(folder)
        if os.path.exists(path):
            os.remove(path)  # the file is gone before the delete reaches it
        return n

    monkeypatch.setattr(oc, "_count_files", count_then_vanish)
    oc.remove_library_cache(1)
    assert not os.path.exists(path) and not os.path.exists(oc.thumb_dir(1))


def test_sweep_strays_keeps_active_libraries_and_deletes_the_rest(bases):
    thumbs, audio = bases
    stray_thumb = _touch(str(thumbs / f"{KEY}.webp"))
    stray_mp3 = _touch(str(audio / f"{KEY}.mp3"))
    stray_marker = _touch(str(thumbs / f"{KEY}.webp.failed"))
    other = _touch(str(thumbs / "notes.txt"))
    live = _touch(os.path.join(oc.thumb_dir(1), f"{KEY}.webp"))
    gone_a = _touch(os.path.join(oc.thumb_dir(2), f"{KEY}.webp"))
    gone_b = _touch(os.path.join(oc.audio_dir(2), f"{KEY}.mp3"))
    assert oc.sweep_strays({1}) == 5
    for p in (stray_thumb, stray_mp3, stray_marker, gone_a, gone_b):
        assert not os.path.exists(p), p
    assert not os.path.exists(oc.thumb_dir(2)) and not os.path.exists(oc.audio_dir(2))
    assert os.path.exists(live) and os.path.exists(other)


def test_sweep_strays_with_no_cache_folders_is_zero(bases):
    assert oc.sweep_strays({1}) == 0


def test_clear_all_deletes_every_library_cache_and_counts_files(bases):
    _touch(os.path.join(oc.thumb_dir(1), f"{KEY}.webp"))
    _touch(os.path.join(oc.thumb_dir(1), f"{'b' * 40}.webp"))
    _touch(os.path.join(oc.audio_dir(3), f"{KEY}.mp3"))
    assert oc.clear_all() == 3
    assert not os.path.exists(oc.thumb_dir(1)) and not os.path.exists(oc.audio_dir(3))
    assert oc.clear_all() == 0
