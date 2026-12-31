"""Which files each job holds, and the refusal of a file that is already in one."""

import asyncio
import json
import threading

import pytest

from app import queue
from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.file import File
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services import job_files
from app.services.job_files import ClaimedFile, FilesBusy

A = ClaimedFile(1, "/m/a.avi", 100, "h264")
B = ClaimedFile(2, "/m/b.mp4", 200)
C = ClaimedFile(3, "/m/c.mp4", 300)


def _states(job_id):
    return [f["state"] for f in job_files.snapshot(job_id)["files"]]


def test_a_file_in_a_waiting_job_is_refused():
    job_files.claim(1, "video", [A, B])
    with pytest.raises(FilesBusy) as e:
        job_files.claim(2, "video", [B, C])
    assert e.value.names == ["b.mp4"]
    job_files.claim(3, "video", [C])  # a refused claim holds nothing


def test_the_same_id_of_another_kind_is_free():
    job_files.claim(1, "video", [A])
    job_files.claim(2, "audio", [A])
    job_files.refuse_busy("image", [A.id])


def test_release_frees_the_files_and_keeps_the_result(tmp_path):
    result = tmp_path / "a.mkv"
    result.write_bytes(b"12345")
    job_files.claim(1, "video", [A])
    job_files.finish_file(1, A.path, None, str(result))
    job_files.release(1)
    assert job_files.snapshot(1) == {
        "kind": "video",
        "files": [
            {
                "id": 1,
                "path": "/m/a.avi",
                "state": "done",
                "size": 100,
                "codec": "h264",
                "result_path": str(result),
                "result_size": 5,
                "error": None,
            }
        ],
    }
    job_files.claim(2, "video", [A])


def test_a_finished_file_is_free_while_its_job_goes_on():
    job_files.claim(1, "video", [A, B])
    job_files.finish_file(1, A.path, None, A.path)
    job_files.claim(2, "video", [A])
    with pytest.raises(FilesBusy):
        job_files.claim(3, "video", [B])


def test_a_failed_file_carries_its_error():
    job_files.claim(1, "video", [A])
    job_files.finish_file(1, A.path, "encoder failed")
    f = job_files.snapshot(1)["files"][0]
    assert (f["state"], f["error"], f["result_path"]) == ("failed", "encoder failed", None)


def test_progress_lists_only_files_being_worked_on():
    job_files.claim(1, "video", [A, B])
    assert job_files.active_progress(1) == {}
    job_files.set_progress(1, A.path, 0.5)
    assert job_files.active_progress(1) == {A.id: 0.5}
    assert _states(1) == ["running", "queued"]
    job_files.finish_file(1, A.path, None, A.path)
    job_files.set_progress(1, A.path, 0.9)  # a late report cannot reopen it
    assert job_files.active_progress(1) == {}


def test_a_file_stopped_half_way_reads_as_queued_after_the_job():
    job_files.claim(1, "video", [A])
    job_files.set_progress(1, A.path, 0.5)
    job_files.release(1)
    assert _states(1) == ["queued"]


def test_unknown_jobs_are_ignored():
    job_files.set_progress(99, "/x", 0.5)
    job_files.finish_file(99, "/x", None)
    job_files.release(99)
    assert job_files.snapshot(99) is None


def test_only_the_newest_fifty_finished_jobs_are_kept():
    for job_id in range(1, 53):
        job_files.claim(job_id, "video", [A])
        job_files.release(job_id)
    assert job_files.snapshot(2) is None
    assert job_files.snapshot(3) is not None


def test_the_refusal_names_the_files():
    assert str(FilesBusy(["a.mp4"])) == (
        "a.mp4 is already in a job. Wait for it to finish, or stop it."
    )
    assert str(FilesBusy(["a.mp4", "b.mp4", "c.mp4"])).startswith(
        "a.mp4 and 2 more are already in a job."
    )


# Through the app


@pytest.fixture
def lib(lib_env, monkeypatch):
    async def fake_enqueue(job_id, fn, *args):
        queue._pending.add(job_id)
        lib_env.enqueued.append((job_id, fn.__name__, args))

    for module in (
        "compress",
        "toolbox",
        "splice",
        "audio_compress",
        "audio_toolbox",
        "image_compress",
        "image_upscale",
    ):
        monkeypatch.setattr(f"app.api.{module}.enqueue", fake_enqueue)
    monkeypatch.setattr("app.queue.enqueue", fake_enqueue)
    for module in ("compress", "toolbox", "audio_compress"):
        monkeypatch.setattr(f"app.api.{module}.SessionLocal", lib_env.Session)
    yield lib_env
    queue._pending.clear()


def _seed(lib, library_model, file_model, count, ext, **extra):
    db = lib.Session()
    try:
        library = library_model(name=ext, path=str(lib.root / ext))
        db.add(library)
        db.flush()
        (lib.root / ext).mkdir()
        rows = []
        for i in range(count):
            path = lib.root / ext / f"f{i}.{ext}"
            path.write_bytes(b"x" * 10)
            rows.append(
                file_model(
                    library_id=library.id,
                    path=str(path),
                    filename=path.name,
                    extension=ext,
                    size=10,
                    **extra,
                )
            )
        db.add_all(rows)
        db.commit()
        return library.id, [r.id for r in rows], [r.path for r in rows]
    finally:
        db.close()


def _videos(lib, count=2):
    return _seed(lib, Library, File, count, "mp4", codec_name="h264", duration=60.0)


def _job_count(lib):
    db = lib.Session()
    try:
        return db.query(Job).count()
    finally:
        db.close()


def test_a_second_compress_of_the_same_file_is_409_and_leaves_no_job(lib):
    _, ids, _ = _videos(lib)
    first = lib.client.post("/api/compress/start", json={"file_ids": ids})
    assert first.status_code == 200
    r = lib.client.post("/api/compress/start", json={"file_ids": [ids[1]]})
    assert r.status_code == 409
    assert "f1.mp4 is already in a job" in r.json()["detail"]
    assert _job_count(lib) == 1
    files = lib.client.get(f"/api/jobs/{first.json()['job_id']}/files").json()
    assert files["kind"] == "video"
    assert [(f["id"], f["codec"], f["size"]) for f in files["files"]] == [
        (ids[0], "h264", 10),
        (ids[1], "h264", 10),
    ]


def test_two_jobs_on_different_files_both_queue(lib):
    _, ids, _ = _videos(lib)
    for file_id in ids:
        assert lib.client.post("/api/compress/start", json={"file_ids": [file_id]}).is_success
    assert _job_count(lib) == 2


def test_a_toolbox_fix_of_a_file_being_compressed_is_409(lib):
    _, ids, _ = _videos(lib)
    lib.client.post("/api/compress/start", json={"file_ids": ids})
    r = lib.client.post("/api/toolbox/start", json={"file_ids": [ids[0]], "faststart": True})
    assert r.status_code == 409


@pytest.mark.media
def test_audio_jobs_refuse_each_others_files(lib):
    _, ids, _ = _seed(lib, AudioLibrary, AudioFile, 1, "mp3", codec_name="mp3", duration=60.0)
    assert lib.client.post(
        "/api/audio-toolbox/start", json={"file_ids": ids, "normalize": True}
    ).is_success
    r = lib.client.post(
        "/api/audio-compress/start", json={"file_ids": ids, "codec": "aac", "bitrate": 128}
    )
    assert r.status_code == 409


def test_image_compress_holds_only_the_files_it_will_run(lib):
    library_id, ids, _ = _seed(lib, ImageLibrary, ImageFile, 1, "jpg")
    db = lib.Session()
    odd = lib.root / "jpg" / "odd.svg"
    odd.write_bytes(b"x")
    row = ImageFile(
        library_id=library_id, path=str(odd), filename="odd.svg", extension="svg", size=1
    )
    db.add(row)
    db.commit()
    skipped = row.id
    db.close()
    settings = {"format": "webp", "quality": 80, "live_photos": "skip"}
    r = lib.client.post("/api/image-compress/start", json={**settings, "file_ids": [*ids, skipped]})
    assert r.status_code == 200, r.text
    held = lib.client.get(f"/api/jobs/{r.json()['job_id']}/files").json()["files"]
    assert [f["id"] for f in held] == ids
    again = lib.client.post("/api/image-compress/start", json={**settings, "file_ids": ids})
    assert again.status_code == 409


def test_deleting_a_video_in_a_job_is_409_and_the_file_stays(lib):
    library_id, ids, paths = _videos(lib)
    job_files.claim(1, "video", [ClaimedFile(ids[0], paths[0], 10)])
    for route in ("duplicates", "cleanup"):
        r = lib.client.request(
            "DELETE", f"/api/libraries/{library_id}/{route}", json={"file_ids": ids}
        )
        assert r.status_code == 409
    db = lib.Session()
    assert db.query(File).count() == 2
    db.close()


def test_deleting_audio_in_a_job_is_409(lib):
    library_id, ids, paths = _seed(lib, AudioLibrary, AudioFile, 1, "mp3")
    job_files.claim(1, "audio", [ClaimedFile(ids[0], paths[0], 10)])
    r = lib.client.post("/api/audio-files/delete", json={"library_id": library_id, "file_ids": ids})
    assert r.status_code == 409


def test_removing_an_image_in_a_job_is_409(lib):
    _, ids, paths = _seed(lib, ImageLibrary, ImageFile, 1, "jpg")
    job_files.claim(1, "image", [ClaimedFile(ids[0], paths[0], 10)])
    assert lib.client.post("/api/images/remove", json={"ids": ids}).status_code == 409


def test_a_cpu_retry_claims_its_files(lib):
    _, ids, paths = _videos(lib)
    db = lib.Session()
    failed = Job(
        type=JobType.COMPRESS,
        status=JobStatus.FAILED,
        settings=json.dumps({"codec": "hevc", "gpu_failed": [paths[0]]}),
    )
    db.add(failed)
    db.commit()
    failed_id = failed.id
    db.close()
    r = lib.client.post(f"/api/jobs/{failed_id}/retry-cpu")
    assert r.status_code == 200, r.text
    held = job_files.snapshot(r.json()["job_id"])["files"]
    assert [f["id"] for f in held] == [ids[0]]
    assert lib.client.post("/api/compress/start", json={"file_ids": ids}).status_code == 409


def test_cancelling_a_waiting_job_frees_its_files(lib):
    _, ids, _ = _videos(lib)
    job_id = lib.client.post("/api/compress/start", json={"file_ids": ids}).json()["job_id"]
    assert lib.client.post(f"/api/jobs/{job_id}/cancel").status_code == 202
    assert lib.client.post("/api/compress/start", json={"file_ids": ids}).status_code == 200


def test_clearing_history_forgets_ended_jobs_only(lib):
    _, ids, _ = _videos(lib)
    first = lib.client.post("/api/compress/start", json={"file_ids": [ids[0]]}).json()["job_id"]
    second = lib.client.post("/api/compress/start", json={"file_ids": [ids[1]]}).json()["job_id"]
    lib.client.post(f"/api/jobs/{first}/cancel")
    lib.client.delete("/api/jobs/history")
    assert job_files.snapshot(first) is None  # SQLite may give its id to the next job
    assert job_files.snapshot(second) is not None


def test_the_files_route_for_other_jobs(lib):
    db = lib.Session()
    scan = Job(type=JobType.SCAN, status=JobStatus.RUNNING)
    db.add(scan)
    db.commit()
    scan_id = scan.id
    db.close()
    assert lib.client.get(f"/api/jobs/{scan_id}/files").json() == {"kind": None, "files": []}
    assert lib.client.get("/api/jobs/99999/files").status_code == 404


def test_the_stream_carries_file_progress(lib):
    from app.api.jobs import active_jobs

    _, ids, paths = _videos(lib)
    job_id = lib.client.post("/api/compress/start", json={"file_ids": ids}).json()["job_id"]
    job_files.set_progress(job_id, paths[0], 0.4567)
    db = lib.Session()
    [job] = active_jobs(db)
    db.close()
    assert job["file_progress"] == {ids[0]: 0.46}


# Through the queue


def _queue(n):
    queue._queue = None
    queue._pending.clear()
    queue._loop = None
    queue.init_queue(n)


def test_a_crashed_job_frees_its_files(monkeypatch):
    monkeypatch.setattr("app.services.stats.record_finished_job", lambda job_id: None)
    monkeypatch.setattr(queue, "_mark_job_crashed", lambda job_id, exc: None)

    def job():
        raise RuntimeError("boom")

    async def scenario():
        _queue(1)
        await queue.start_worker()
        job_files.claim(1, "video", [A])
        await queue.enqueue(1, job)
        await asyncio.sleep(0.2)

    asyncio.run(scenario())
    job_files.claim(2, "video", [A])


@pytest.mark.heavy
def test_a_job_removed_while_it_waits_for_its_turn_never_runs(monkeypatch):
    monkeypatch.setattr("app.services.stats.record_finished_job", lambda job_id: None)
    ran = []

    async def scenario():
        _queue(1)
        await queue.start_worker()
        gate = threading.Event()
        await queue.enqueue(1, gate.wait, 5)
        await queue.enqueue(2, ran.append, 2)
        await queue.enqueue(3, ran.append, 3)
        await asyncio.sleep(0.2)
        assert queue.cancel_pending(2)
        gate.set()
        await asyncio.sleep(0.3)

    asyncio.run(scenario())
    assert ran == [3]
