import os

import pytest

from app.models.file import File, FileStatus
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.models.schedule import Schedule
from app.services import common, scanner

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
    s.commit()
    lib_id = lib.id
    s.close()
    return lib_id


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


def test_create_registers_the_library_and_starts_watching_it(lib_env):
    root = lib_env.root / "movies"
    root.mkdir()

    r = lib_env.client.post(API, json={"name": "Movies", "path": str(root)})

    assert r.status_code == 201
    (lib,) = r.json()
    assert (lib["name"], lib["path"]) == ("Movies", str(root))
    assert lib_env.events == [("watch", "video", lib["id"])]


def test_create_rejects_a_missing_folder_and_a_file(lib_env):
    f = _write(lib_env.root / "afile.txt")

    for path in (str(lib_env.root / "nope"), f):
        r = lib_env.client.post(API, json={"name": "x", "path": path})
        assert r.status_code == 400, path
    assert lib_env.events == []


def test_create_rejects_the_same_folder_twice_even_spelled_differently(lib_env):
    root = lib_env.root / "movies"
    root.mkdir()
    assert lib_env.client.post(API, json={"name": "a", "path": str(root)}).status_code == 201

    for spelling in (str(root), str(root) + "/", str(root) + "/."):
        r = lib_env.client.post(API, json={"name": "b", "path": spelling})
        assert r.status_code == 400, spelling


def test_create_rejects_a_folder_inside_or_around_an_existing_library(lib_env):
    outer = lib_env.root / "media"
    inner = outer / "movies"
    inner.mkdir(parents=True)
    other = lib_env.root / "media2"
    other.mkdir()
    assert lib_env.client.post(API, json={"name": "outer", "path": str(outer)}).status_code == 201

    inside = lib_env.client.post(API, json={"name": "inner", "path": str(inner)})
    sibling = lib_env.client.post(API, json={"name": "other", "path": str(other)})

    assert inside.status_code == 400 and "overlaps" in inside.json()["detail"]
    assert sibling.status_code == 201

    parent_of = lib_env.client.post(API, json={"name": "up", "path": str(lib_env.root)})
    assert parent_of.status_code == 400


def test_split_creates_one_library_per_visible_subfolder(lib_env):
    for name in ("Action", "Drama", ".hidden"):
        (lib_env.root / "all" / name).mkdir(parents=True)
    _write(lib_env.root / "all" / "loose-file.mp4")

    r = lib_env.client.post(
        API, json={"path": str(lib_env.root / "all"), "split_into_sublibraries": True}
    )

    assert r.status_code == 201
    assert sorted(lib["name"] for lib in r.json()) == ["Action", "Drama"]
    assert [e[0] for e in lib_env.events] == ["watch", "watch"]


def test_split_skips_subfolders_that_already_have_a_library(lib_env):
    for name in ("Action", "Drama"):
        (lib_env.root / "all" / name).mkdir(parents=True)
    _library(lib_env, lib_env.root / "all" / "Action")

    r = lib_env.client.post(
        API, json={"path": str(lib_env.root / "all"), "split_into_sublibraries": True}
    )

    assert [lib["name"] for lib in r.json()] == ["Drama"]


def test_split_errors(lib_env):
    empty = lib_env.root / "empty"
    empty.mkdir()
    body = {"split_into_sublibraries": True}

    assert lib_env.client.post(API, json={**body, "path": str(empty)}).status_code == 422
    missing = lib_env.client.post(API, json={**body, "path": str(lib_env.root / "gone")})
    assert missing.status_code == 400


def test_list_get_and_update(lib_env):
    root = lib_env.root / "m"
    root.mkdir()
    lib_id = _library(lib_env, root)
    _file(lib_env, lib_id, _write(root / "a.mp4"))

    listed = lib_env.client.get(API).json()
    assert [(lib["id"], lib["file_count"]) for lib in listed] == [(lib_id, 1)]
    assert lib_env.client.get(f"{API}/{lib_id}").json()["name"] == "Movies"

    r = lib_env.client.patch(f"{API}/{lib_id}", json={"name": "Films"})
    assert r.status_code == 200 and r.json()["name"] == "Films"
    assert lib_env.client.get(f"{API}/999").status_code == 404
    assert lib_env.client.patch(f"{API}/999", json={"name": "x"}).status_code == 404


def test_leftovers_counts_backups_in_every_originals_folder(lib_env):
    root = lib_env.root / "m"
    _write(root / "_originals/video/a.mp4", 100)
    _write(root / "sub/_originals/video/b.mp4", 50)
    _write(root / "keep.mp4", 999)
    lib_id = _library(lib_env, root)

    body = lib_env.client.get(f"{API}/{lib_id}/leftovers").json()

    assert body == {
        "has_leftovers": True,
        "dir_name": "_originals/video",
        "count": 2,
        "total_bytes": 150,
    }


def test_leftovers_when_there_are_none_and_for_an_unknown_library(lib_env):
    root = lib_env.root / "m"
    root.mkdir()
    lib_id = _library(lib_env, root)

    assert lib_env.client.get(f"{API}/{lib_id}/leftovers").json()["has_leftovers"] is False
    assert lib_env.client.get(f"{API}/999/leftovers").status_code == 404


def test_delete_removes_rows_thumbnails_markers_and_schedules_but_never_the_media(lib_env):
    root = lib_env.root / "m"
    media = _write(root / "a.mp4")
    lib_id = _library(lib_env, root)
    file_id = _file(lib_env, lib_id, media)
    _write(lib_env.thumbs / f"{file_id}.jpg")
    _write(lib_env.thumbs / f"{file_id}.jpg.failed")
    s = lib_env.Session()
    s.add(Schedule(library_id=lib_id, job_type=JobType.SCAN, cron_expr="0 3 * * *"))
    s.commit()
    s.close()

    r = lib_env.client.delete(f"{API}/{lib_id}")

    assert r.status_code == 204
    s = lib_env.Session()
    assert s.get(Library, lib_id) is None
    assert s.query(File).count() == 0 and s.query(Schedule).count() == 0
    s.close()
    assert not os.path.exists(lib_env.thumbs / f"{file_id}.jpg")
    assert not os.path.exists(lib_env.thumbs / f"{file_id}.jpg.failed")
    assert os.path.exists(media)


def test_delete_stops_the_watcher_before_anything_else(lib_env):
    root = lib_env.root / "m"
    root.mkdir()
    lib_id = _library(lib_env, root)

    lib_env.client.delete(f"{API}/{lib_id}")

    assert lib_env.events == [("unwatch", "video", lib_id)]


def test_delete_keeps_originals_unless_asked_and_then_removes_only_those(lib_env):
    root = lib_env.root / "m"
    live = _write(root / "a.mp4")
    backup = _write(root / "_originals/video/a.mp4")
    nested = _write(root / "sub/_originals/video/b.mp4")
    lib_id = _library(lib_env, root)
    other_id = _library(lib_env, lib_env.root / "other", name="Other")

    lib_env.client.delete(f"{API}/{lib_id}")
    assert os.path.exists(backup) and os.path.exists(nested)

    lib_env.client.delete(f"{API}/{other_id}?delete_leftovers=true")
    assert os.path.exists(backup)

    again = _library(lib_env, root, name="Movies again")
    lib_env.client.delete(f"{API}/{again}?delete_leftovers=true")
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

    lib_env.client.delete(f"{API}/{lib_id}")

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
    s.add(Library(id=7, name="V", path=str(lib_env.root / "v")))
    s.add(ImageLibrary(id=7, name="I", path=str(lib_env.root / "i")))
    image_scan = Job(type=JobType.IMAGE_SCAN, status=JobStatus.RUNNING, library_id=7)
    s.add(image_scan)
    s.commit()
    image_scan_id = image_scan.id
    s.close()

    lib_env.client.delete(f"{API}/7")

    try:
        assert not common.should_cancel(image_scan_id)
        s = lib_env.Session()
        assert s.get(Job, image_scan_id).library_id == 7
        s.close()
    finally:
        common.clear_cancel(image_scan_id)


def test_delete_unknown_library_404s(lib_env):
    assert lib_env.client.delete(f"{API}/999").status_code == 404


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
    _write(lib_env.thumbs / f"{a}.jpg")

    assert removal(lib_id, [a, b]).status_code == 204

    assert (root / "_originals/video/a.mp4").exists() and (root / "_originals/video/b.mp4").exists()
    assert not (root / "a.mp4").exists() and (root / "keep.mp4").exists()
    assert _file_ids(lib_env, lib_id) == [keep]
    assert not os.path.exists(lib_env.thumbs / f"{a}.jpg")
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
    assert lib_env.enqueued == [(None, "scan_library", (lib_id,))]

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


def test_scanner_module_thumbnail_dir_is_isolated(lib_env):
    assert scanner.thumbnail_path(1) == str(lib_env.thumbs / "1.jpg")
