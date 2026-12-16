import os

import pytest

from app.services import observatory_cache as oc
from app.services import observatory_files as of
from app.services import thumbs

KEY = "a" * 40


@pytest.fixture
def bases(tmp_path, monkeypatch):
    shared, audio = tmp_path / "thumbs", tmp_path / "audio"
    monkeypatch.setattr(thumbs, "ROOT", str(shared))
    monkeypatch.setattr(of, "AUDIO_DIR", str(audio))
    return shared, audio


def _touch(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as fh:
        fh.write(b"x")
    return path


def test_each_library_gets_its_own_audio_folder_under_the_base(bases):
    _, audio = bases
    assert oc.audio_dir(1) == os.path.join(str(audio), "lib1")
    assert oc.audio_dir(1) != oc.audio_dir(2)


def test_remove_library_cache_deletes_only_that_librarys_copies(bases):
    _touch(os.path.join(oc.audio_dir(1), f"{KEY}.mp3"))
    keep = _touch(os.path.join(oc.audio_dir(2), f"{KEY}.mp3"))
    oc.remove_library_cache(1)
    assert not os.path.exists(oc.audio_dir(1))
    assert os.path.exists(keep)


def test_remove_library_cache_tolerates_a_missing_folder(bases):
    oc.remove_library_cache(7)


def test_remove_library_cache_tolerates_a_file_vanishing_mid_delete(bases, monkeypatch):
    path = _touch(os.path.join(oc.audio_dir(1), f"{KEY}.mp3"))
    real_count = oc._count_files

    def count_then_vanish(folder):
        n = real_count(folder)
        if os.path.exists(path):
            os.remove(path)
        return n

    monkeypatch.setattr(oc, "_count_files", count_then_vanish)
    oc.remove_library_cache(1)
    assert not os.path.exists(path) and not os.path.exists(oc.audio_dir(1))


def test_sweep_strays_keeps_active_libraries_and_deletes_the_rest(bases):
    _, audio = bases
    stray_mp3 = _touch(str(audio / f"{KEY}.mp3"))
    other = _touch(str(audio / "notes.txt"))
    old_numbered = _touch(str(audio / "1" / f"{KEY}.mp3"))
    live = _touch(os.path.join(oc.audio_dir(1), f"{KEY}.mp3"))
    gone = _touch(os.path.join(oc.audio_dir(2), f"{KEY}.mp3"))
    assert oc.sweep_strays({1}) == 3
    for p in (stray_mp3, gone, old_numbered):
        assert not os.path.exists(p), p
    assert not os.path.exists(oc.audio_dir(2))
    assert os.path.exists(live) and os.path.exists(other)


def test_sweep_strays_with_no_cache_folders_is_zero(bases):
    assert oc.sweep_strays({1}) == 0


def test_clear_all_deletes_every_copy_and_every_thumbnail_and_counts_files(bases):
    _touch(thumbs.path_of("image", 4))
    _touch(thumbs.path_of("video", 5, 240))
    _touch(os.path.join(oc.audio_dir(3), f"{KEY}.mp3"))
    assert oc.clear_all() == 3
    assert not os.path.exists(oc.audio_dir(3))
    assert thumbs.present("image") == set()
    assert oc.clear_all() == 0
