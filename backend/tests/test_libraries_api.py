import os

import pytest

from app.models.file import File, FileStatus
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.models.schedule import Schedule
from app.services import common, thumbs
from app.services.library_folders import attach_folder

API = "/api/libraries"


def _write(path, size=10):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as fh:
        fh.write(b"x" * size)
    return str(path)


def _library(env, path, name="Movies"):
    s = env.Session()
    lib = Library(name=name, path=str(path))
    s.add(lib)
    attach_folder(s, lib)
    s.commit()
    lib_id = lib.id
    s.close()
    return lib_id


def _remove(env, lib_id, **params):
    """Remove a video library the way the app does: through its folder."""
    s = env.Session()
    folder_id = s.get(Library, lib_id).folder_id
    s.close()
    return env.client.delete(f"/api/library-folders/{folder_id}", params=params)


def _file(env, lib_id, path, size=10, status=FileStatus.DONE):
    s = env.Session()
    row = File(
        library_id=lib_id,
        path=str(path),
        filename=os.path.basename(path),
        extension=os.path.splitext(path)[1].lstrip("."),
        size=size,
        status=status,
    )
    s.add(row)
    s.commit()
    row_id = row.id
    s.close()
    return row_id


def _file_ids(env, lib_id):
    s = env.Session()
    try:
        return sorted(r.id for r in s.query(File).filter(File.library_id == lib_id))
    finally:
        s.close()


def test_list_counts_the_files_of_each_library(lib_env):
    root = lib_env.root / "m"
    root.mkdir()
    lib_id = _library(lib_env, root)
    _file(lib_env, lib_id, _write(root / "a.mp4"))

    listed = lib_env.client.get(API).json()
    assert [(lib["id"], lib["file_count"]) for lib in listed] == [(lib_id, 1)]


def test_delete_removes_rows_thumbnails_markers_and_schedules_but_never_the_media(lib_env):
    root = lib_env.root / "m"
    media = _write(root / "a.mp4")
    lib_id = _library(lib_env, root)
    file_id = _file(lib_env, lib_id, media)
    _write(thumbs.path_of("video", file_id))
    _write(thumbs.path_of("video", file_id) + ".failed")
    s = lib_env.Session()
    s.add(Schedule(library_id=lib_id, job_type=JobType.SCAN, cron_expr="0 3 * * *"))
    s.commit()
    s.close()

    r = _remove(lib_env, lib_id)

    assert r.status_code == 204
    s = lib_env.Session()
    assert s.get(Library, lib_id) is None
    assert s.query(File).count() == 0 and s.query(Schedule).count() == 0
    s.close()
    assert not os.path.exists(thumbs.path_of("video", file_id))
    assert not os.path.exists(thumbs.path_of("video", file_id) + ".failed")
    assert os.path.exists(media)


def test_delete_stops_the_watcher_before_anything_else(lib_env):
    root = lib_env.root / "m"
    root.mkdir()
    lib_id = _library(lib_env, root)

    _remove(lib_env, lib_id)

    assert lib_env.events == [("unwatch", "video", lib_id)]


def test_delete_keeps_originals_unless_asked_and_then_removes_only_those(lib_env):
    root = lib_env.root / "m"
    live = _write(root / "a.mp4")
    backup = _write(root / "_originals/video/a.mp4")
    nested = _write(root / "sub/_originals/video/b.mp4")
    lib_id = _library(lib_env, root)
    other_id = _library(lib_env, lib_env.root / "other", name="Other")

    _remove(lib_env, lib_id)
    assert os.path.exists(backup) and os.path.exists(nested)

    _remove(lib_env, other_id, delete_leftovers=True)
    assert os.path.exists(backup)

    again = _library(lib_env, root, name="Movies again")
    _remove(lib_env, again, delete_leftovers=True)
    assert not os.path.exists(root / "_originals")
    assert not os.path.exists(root / "sub" / "_originals")
    assert os.path.exists(live)


def test_delete_cancels_and_detaches_its_own_running_jobs(lib_env):
    root = lib_env.root / "m"
    root.mkdir()
    lib_id = _library(lib_env, root)
    s = lib_env.Session()
    running = Job(type=JobType.SCAN, status=JobStatus.RUNNING, library_id=lib_id)
    done = Job(type=JobType.SCAN, status=JobStatus.COMPLETED, library_id=lib_id)
    s.add_all([running, done])
    s.commit()
    running_id, done_id = running.id, done.id
    s.close()

    _remove(lib_env, lib_id)

    try:
        assert common.should_cancel(running_id)
        assert not common.should_cancel(done_id)
        s = lib_env.Session()
        assert s.get(Job, running_id).library_id is None
        assert s.get(Job, done_id).library_id is None
        s.close()
    finally:
        common.clear_cancel(running_id)


def test_delete_leaves_another_kinds_jobs_with_the_same_library_id_alone(lib_env):
    s = lib_env.Session()
    video = Library(id=7, name="V", path=str(lib_env.root / "v"))
    image = ImageLibrary(id=7, name="I", path=str(lib_env.root / "i"))
    s.add_all([video, image])
    attach_folder(s, video)
    attach_folder(s, image)
    image_scan = Job(type=JobType.IMAGE_SCAN, status=JobStatus.RUNNING, library_id=7)
    s.add(image_scan)
    s.commit()
    image_scan_id = image_scan.id
    s.close()

    _remove(lib_env, 7)

    try:
        assert not common.should_cancel(image_scan_id)
        s = lib_env.Session()
        assert s.get(Job, image_scan_id).library_id == 7
        s.close()
    finally:
        common.clear_cancel(image_scan_id)


@pytest.fixture(params=["cleanup", "duplicates"])
def removal(request, lib_env):
    def call(lib_id, ids):
        return lib_env.client.request(
            "DELETE", f"{API}/{lib_id}/{request.param}", json={"file_ids": ids}
        )

    return call


def _library_with_files(env, *names, size=10):
    root = env.root / "m"
    lib_id = _library(env, root)
    ids = [_file(env, lib_id, _write(root / n, size), size=size) for n in names]
    return root, lib_id, ids


def test_removal_moves_files_to_originals_forgets_rows_and_credits_stats(lib_env, removal):
    root, lib_id, (a, b, keep) = _library_with_files(lib_env, "a.mp4", "b.mp4", "keep.mp4", size=40)
    _write(thumbs.path_of("video", a))

    assert removal(lib_id, [a, b]).status_code == 204

    assert (root / "_originals/video/a.mp4").exists() and (root / "_originals/video/b.mp4").exists()
    assert not (root / "a.mp4").exists() and (root / "keep.mp4").exists()
    assert _file_ids(lib_env, lib_id) == [keep]
    assert not os.path.exists(thumbs.path_of("video", a))
    assert lib_env.removals == [("video", 2, 80)]


def test_removal_never_overwrites_an_existing_backup(lib_env, removal):
    root, lib_id, (movie,) = _library_with_files(lib_env, "movie.mp4")
    _write(root / "_originals/video" / "movie.mp4", 3)

    assert removal(lib_id, [movie]).status_code == 204

    backups = sorted(set(os.listdir(root / "_originals/video")) - {".plexignore"})
    assert len(backups) == 2
    assert (root / "_originals/video/movie.mp4").stat().st_size == 3
    assert not (root / "movie.mp4").exists()


def test_removal_survives_repeated_name_collisions(lib_env, removal):
    root, lib_id, (movie,) = _library_with_files(lib_env, "movie.mp4")
    _write(root / "_originals/video/movie.mp4", 1)
    _write(root / "_originals/video/movie_1.mp4", 2)

    assert removal(lib_id, [movie]).status_code == 204

    folder = root / "_originals/video"
    sizes = sorted(p.stat().st_size for p in folder.iterdir() if p.name != ".plexignore")
    assert sizes == [1, 2, 10]


def test_removal_ignores_unknown_ids_and_files_of_other_libraries(lib_env, removal):
    root, lib_id, (mine,) = _library_with_files(lib_env, "mine.mp4")
    other_root = lib_env.root / "other"
    other_lib = _library(lib_env, other_root, name="Other")
    theirs = _file(lib_env, other_lib, _write(other_root / "theirs.mp4"))

    assert removal(lib_id, [mine, theirs, 99999]).status_code == 204

    assert (other_root / "theirs.mp4").exists()
    assert _file_ids(lib_env, other_lib) == [theirs]
    assert lib_env.removals == [("video", 1, 10)]


def test_removing_a_file_that_is_already_gone_forgets_the_row_without_crediting(lib_env, removal):
    root, lib_id, (gone,) = _library_with_files(lib_env, "gone.mp4")
    os.remove(root / "gone.mp4")

    assert removal(lib_id, [gone]).status_code == 204

    assert _file_ids(lib_env, lib_id) == []
    assert lib_env.removals == [("video", 0, 0)]


def test_one_file_that_cannot_be_moved_does_not_strand_the_others(lib_env, removal, monkeypatch):
    import shutil

    root, lib_id, (a, b, c) = _library_with_files(lib_env, "a.mp4", "b.mp4", "c.mp4")
    real_move = shutil.move

    def flaky(src, dst):
        if src.endswith("b.mp4"):
            raise PermissionError("read-only")
        return real_move(src, dst)

    monkeypatch.setattr(shutil, "move", flaky)

    r = removal(lib_id, [a, b, c])

    assert r.status_code == 500 and "b.mp4" in r.json()["detail"]
    assert (root / "b.mp4").exists()
    assert _file_ids(lib_env, lib_id) == [b]
    assert not (root / "a.mp4").exists() and not (root / "c.mp4").exists()
    assert lib_env.removals == [("video", 2, 20)]


def test_removal_404s_for_an_unknown_library(lib_env, removal):
    assert removal(999, [1]).status_code == 404


def test_scan_queues_a_scan_and_refuses_a_second_one(lib_env):
    root = lib_env.root / "m"
    root.mkdir()
    lib_id = _library(lib_env, root)

    assert lib_env.client.post(f"{API}/{lib_id}/scan").status_code == 202
    assert lib_env.enqueued == [(None, "scan_library", (lib_id, False))]
    assert lib_env.client.post(f"{API}/{lib_id}/scan?full=true").status_code == 202
    assert lib_env.enqueued[-1] == (None, "scan_library", (lib_id, True))

    s = lib_env.Session()
    s.add(Job(type=JobType.SCAN, status=JobStatus.RUNNING, library_id=lib_id))
    s.commit()
    s.close()
    assert lib_env.client.post(f"{API}/{lib_id}/scan").status_code == 409
    assert lib_env.client.post(f"{API}/999/scan").status_code == 404


def test_find_duplicates_needs_indexed_files_and_runs_one_at_a_time(lib_env):
    root = lib_env.root / "m"
    lib_id = _library(lib_env, root)
    url = f"{API}/{lib_id}/find-duplicates"

    assert lib_env.client.post(url).status_code == 422
    _file(lib_env, lib_id, _write(root / "a.mp4"))

    r = lib_env.client.post(url)
    assert r.status_code == 202 and r.json()["job_id"]
    assert lib_env.enqueued[-1][1] == "find_duplicates"

    s = lib_env.Session()
    s.add(Job(type=JobType.DUPLICATES, status=JobStatus.PENDING, library_id=lib_id))
    s.commit()
    s.close()
    assert lib_env.client.post(url).status_code == 409
    assert lib_env.client.post(f"{API}/999/find-duplicates").status_code == 404


def test_the_thumbnail_folder_is_isolated(lib_env):
    assert thumbs.path_of("video", 1) == str(lib_env.thumbs / "video" / "1.480.webp")
