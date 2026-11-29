import json

import pytest
from sqlalchemy.orm import sessionmaker

from app.models.file import File
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library


@pytest.fixture
def seeded(engine, tmp_path):
    Session = sessionmaker(bind=engine)
    db = Session()
    lib = Library(name="R", path=str(tmp_path))
    db.add(lib)
    db.commit()
    for name in ("a.mkv", "b.mkv"):
        p = tmp_path / name
        p.write_bytes(b"x")
        db.add(File(library_id=lib.id, path=str(p), filename=name, extension="mkv", size=1))
    db.commit()
    yield Session, tmp_path
    db.query(Job).delete()
    db.query(File).delete()
    db.query(Library).delete()
    db.commit()
    db.close()


def _job(Session, **kw):
    db = Session()
    job = Job(
        type=kw.pop("type", JobType.COMPRESS),
        status=kw.pop("status", JobStatus.COMPLETED),
        library_id=1,
        settings=json.dumps(kw.pop("settings", {})),
        **kw,
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    jid = job.id
    db.close()
    return jid


def test_retry_refuses_a_job_with_no_gpu_failure(client, seeded):
    Session, _tmp = seeded
    jid = _job(Session, status=JobStatus.FAILED, error="1 of 1 file(s) failed")
    assert client.post(f"/api/jobs/{jid}/retry-cpu").status_code == 409


def test_retry_refuses_an_unretryable_type(client, seeded):
    Session, tmp = seeded
    jid = _job(
        Session, type="scan", status=JobStatus.FAILED, settings={"gpu_failed": [str(tmp / "a.mkv")]}
    )
    assert client.post(f"/api/jobs/{jid}/retry-cpu").status_code == 409


def test_retry_404s_for_a_missing_job(client, seeded):
    assert client.post("/api/jobs/999999/retry-cpu").status_code == 404


def test_retry_409s_when_a_file_is_gone(client, seeded):
    Session, tmp = seeded
    jid = _job(Session, settings={"gpu_failed": [str(tmp / "vanished.mkv")]})
    assert client.post(f"/api/jobs/{jid}/retry-cpu").status_code == 409


def test_retry_creates_a_cpu_job_over_only_the_failed_files(client, seeded, monkeypatch):
    Session, tmp = seeded
    queued = {}

    async def fake_enqueue(job_id, fn, *args):
        queued["job_id"], queued["fn"], queued["args"] = job_id, fn, args

    monkeypatch.setattr("app.api.jobs.enqueue", fake_enqueue, raising=False)
    import app.queue

    monkeypatch.setattr(app.queue, "enqueue", fake_enqueue)
    jid = _job(
        Session,
        settings={
            "codec": "hevc",
            "crf": 28,
            "speed": "medium",
            "gpu_failed": [str(tmp / "b.mkv")],
        },
    )
    r = client.post(f"/api/jobs/{jid}/retry-cpu")
    assert r.status_code == 200 and r.json()["job_id"] != jid
    db = Session()
    new = db.get(Job, r.json()["job_id"])
    s = json.loads(new.settings)
    db.close()
    assert s["force_cpu"] is True and s["retry_of"] == jid
    assert s["gpu_failed"] == [str(tmp / "b.mkv")]
    assert queued["args"][1] == [str(tmp / "b.mkv")]  # only the failed file is re-run


def test_a_second_retry_of_the_same_job_is_a_409(client, seeded, monkeypatch):
    Session, tmp = seeded

    async def fake_enqueue(*a, **k):
        pass

    import app.queue

    monkeypatch.setattr(app.queue, "enqueue", fake_enqueue)
    original = _job(Session, settings={"gpu_failed": [str(tmp / "a.mkv")]})
    assert client.post(f"/api/jobs/{original}/retry-cpu").status_code == 200
    assert client.post(f"/api/jobs/{original}/retry-cpu").status_code == 409


def test_two_different_originals_with_identical_settings_both_retry(client, seeded, monkeypatch):
    Session, tmp = seeded

    async def fake_enqueue(*a, **k):
        pass

    import app.queue

    monkeypatch.setattr(app.queue, "enqueue", fake_enqueue)
    settings = {
        "codec": "hevc",
        "crf": 28,
        "speed": "medium",
        "gpu_failed": [str(tmp / "a.mkv")],
    }
    a = _job(Session, settings=settings)
    b = _job(Session, settings=settings)
    assert client.post(f"/api/jobs/{a}/retry-cpu").status_code == 200
    assert client.post(f"/api/jobs/{b}/retry-cpu").status_code == 200


def test_a_splice_job_retries_from_its_source_ids(client, seeded, monkeypatch):
    Session, tmp = seeded
    queued = {}

    async def fake_enqueue(job_id, fn, *args):
        queued["job_id"], queued["fn"], queued["args"] = job_id, fn, args

    import app.queue

    monkeypatch.setattr(app.queue, "enqueue", fake_enqueue)
    db = Session()
    ids = [f.id for f in db.query(File).order_by(File.id).all()]
    db.close()
    jid = _job(
        Session,
        type=JobType.SPLICE_MERGE,
        status=JobStatus.FAILED,
        error="GPU encode failed: boom",
        settings={"file_ids": ids, "output_name": "joined", "verdict": "reencode"},
    )
    r = client.post(f"/api/jobs/{jid}/retry-cpu")
    assert r.status_code == 200
    assert queued["args"][1] == ids  # the ordered source ids, untouched
    db = Session()
    new = db.get(Job, r.json()["job_id"])
    s = json.loads(new.settings)
    db.close()
    assert s["force_cpu"] is True and s["retry_of"] == jid


def test_corrupt_compress_settings_are_a_409_not_a_crash(client, seeded, monkeypatch):
    Session, tmp = seeded

    async def fake_enqueue(*a, **k):
        pass

    import app.queue

    monkeypatch.setattr(app.queue, "enqueue", fake_enqueue)
    jid = _job(
        Session,
        settings={"audio_mode": None, "gpu_failed": [str(tmp / "a.mkv")]},
    )
    assert client.post(f"/api/jobs/{jid}/retry-cpu").status_code == 409
    # and no orphan job was left behind
    db = Session()
    assert db.query(Job).filter(Job.settings.like('%"retry_of"%')).count() == 0
    db.close()


def test_corrupt_splice_file_ids_are_a_409_not_a_crash(client, seeded, monkeypatch):
    Session, _tmp = seeded

    async def fake_enqueue(*a, **k):
        pass

    import app.queue

    monkeypatch.setattr(app.queue, "enqueue", fake_enqueue)
    jid = _job(
        Session,
        type=JobType.SPLICE_MERGE,
        status=JobStatus.FAILED,
        error="GPU encode failed: boom",
        settings={"file_ids": "not-a-list"},
    )
    assert client.post(f"/api/jobs/{jid}/retry-cpu").status_code == 409


def test_a_numeric_string_retry_of_still_blocks_a_second_retry(client, seeded, monkeypatch):
    Session, tmp = seeded

    async def fake_enqueue(*a, **k):
        pass

    import app.queue

    monkeypatch.setattr(app.queue, "enqueue", fake_enqueue)
    original = _job(Session, settings={"gpu_failed": [str(tmp / "a.mkv")]})
    r = client.post(f"/api/jobs/{original}/retry-cpu")
    new_id = r.json()["job_id"]
    # a settings blob that stored the id as a JSON string must still count as a duplicate
    db = Session()
    new = db.get(Job, new_id)
    s = json.loads(new.settings)
    s["retry_of"] = str(original)
    new.settings = json.dumps(s)
    db.commit()
    db.close()
    assert client.post(f"/api/jobs/{original}/retry-cpu").status_code == 409
