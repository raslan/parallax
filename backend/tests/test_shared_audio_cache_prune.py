import os
import time

from sqlalchemy.orm import sessionmaker

from app.services import shared_audio
from app.services.shared_audio import prune_cache


def _touch(folder, name, age_s=0.0):
    path = folder / name
    path.write_bytes(b"x")
    if age_s:
        old = time.time() - age_s
        os.utime(path, (old, old))
    return path


def _names(folder):
    return sorted(p.name for p in folder.iterdir())


def test_entries_of_deleted_files_go_and_live_ones_stay(tmp_path):
    _touch(tmp_path, "1-100-5.npy")
    _touch(tmp_path, "2-100-5.npy")
    _touch(tmp_path, "audio-1-100-5.npy")
    _touch(tmp_path, "audio-9-100-5.npy")

    removed = prune_cache({"video": {1}, "audio": {1}}, cache_dir=str(tmp_path))

    assert removed == 2
    assert _names(tmp_path) == ["1-100-5.npy", "audio-1-100-5.npy"]


def test_only_the_newest_version_of_a_changed_file_stays(tmp_path):
    _touch(tmp_path, "1-100-5.npy")
    _touch(tmp_path, "1-120-9.npy")
    _touch(tmp_path, "1-130-7.npy")

    prune_cache({"video": {1}}, cache_dir=str(tmp_path))

    assert _names(tmp_path) == ["1-120-9.npy"]


def test_video_and_audio_with_the_same_id_do_not_prune_each_other(tmp_path):
    _touch(tmp_path, "3-100-5.npy")
    _touch(tmp_path, "audio-3-100-5.npy")

    prune_cache({"video": {3}, "audio": set()}, cache_dir=str(tmp_path))

    assert _names(tmp_path) == ["3-100-5.npy"]


def test_old_temp_files_go_but_a_fresh_one_may_be_a_write_in_progress(tmp_path):
    _touch(tmp_path, "1-100-5.4242-1.tmp.npy", age_s=7200)
    _touch(tmp_path, "1-100-6.4243-1.tmp.npy")
    _touch(tmp_path, "1-100-5.npy")

    prune_cache({"video": {1}}, cache_dir=str(tmp_path))

    assert _names(tmp_path) == ["1-100-5.npy", "1-100-6.4243-1.tmp.npy"]


def test_unknown_files_and_unknown_kinds_are_left_alone(tmp_path):
    _touch(tmp_path, "notes.txt")
    _touch(tmp_path, "podcast-1-100-5.npy")

    prune_cache({"video": set(), "audio": set()}, cache_dir=str(tmp_path))

    assert _names(tmp_path) == ["notes.txt", "podcast-1-100-5.npy"]


def test_a_missing_cache_folder_is_fine(tmp_path):
    assert prune_cache({"video": set()}, cache_dir=str(tmp_path / "nope")) == 0


def test_the_database_wrapper_keeps_live_ids_and_never_raises(tmp_path, monkeypatch, engine):
    import app.database
    from app.models.file import File
    from app.models.library import Library

    Session = sessionmaker(bind=engine)
    monkeypatch.setattr(app.database, "SessionLocal", Session)
    monkeypatch.setattr(shared_audio, "CACHE_DIR", str(tmp_path))
    with Session() as db:
        lib = Library(name="L", path=str(tmp_path))
        db.add(lib)
        db.commit()
        db.add(File(id=1, library_id=lib.id, path=str(tmp_path / "a.mp4"), filename="a.mp4"))
        db.commit()
    _touch(tmp_path, "1-100-5.npy")
    _touch(tmp_path, "2-100-5.npy")

    assert shared_audio.prune_cache_from_db() == 1
    assert _names(tmp_path) == ["1-100-5.npy"]

    monkeypatch.setattr(app.database, "SessionLocal", lambda: 1 / 0)
    assert shared_audio.prune_cache_from_db() == 0
