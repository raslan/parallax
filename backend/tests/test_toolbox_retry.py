"""run_toolbox_job under a GPU encode failure — the same partial-job contract as Compress."""

from sqlalchemy.orm import sessionmaker

from app.models.file import File
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services.retry_cpu import gpu_failed_paths


def _seed(engine, tmp_path, n):
    Session = sessionmaker(bind=engine)
    db = Session()
    lib = Library(name="T", path=str(tmp_path))
    db.add(lib)
    db.commit()
    paths = []
    for i in range(n):
        p = tmp_path / f"v{i}.mkv"
        p.write_bytes(b"x")
        db.add(File(library_id=lib.id, path=str(p), filename=p.name, extension="mkv", size=1))
        paths.append(str(p))
    db.commit()
    job = Job(type=JobType.TOOLBOX_FIX, status=JobStatus.PENDING, library_id=lib.id)
    db.add(job)
    db.commit()
    job_id = job.id
    db.close()
    return job_id, paths


def _run(engine, job_id, paths, monkeypatch, outcomes):
    import app.services.toolbox as tb

    monkeypatch.setattr(tb, "SessionLocal", sessionmaker(bind=engine))
    monkeypatch.setattr(tb, "_rescan_after_job", lambda *a, **k: None)
    it = iter(outcomes)

    def fake_fix_one(path, *a, **kw):
        ok, err, gpu = next(it)
        return ok, err, (path if ok else None), gpu

    monkeypatch.setattr(tb, "_toolbox_fix_one", fake_fix_one)
    tb.run_toolbox_job(job_id, paths, {"rotate_deg": 90}, keep_original=False)
    return job_id


def test_a_mostly_successful_fix_job_keeps_completed(engine, tmp_path, monkeypatch):
    job_id, paths = _seed(engine, tmp_path, 3)
    _run(
        engine,
        job_id,
        paths,
        monkeypatch,
        [(True, None, False), (False, "GPU encode failed: boom", True), (True, None, False)],
    )
    db = sessionmaker(bind=engine)()
    job = db.get(Job, job_id)
    assert job.status == JobStatus.COMPLETED
    assert gpu_failed_paths(job.settings) == [paths[1]]
    db.close()


def test_a_fix_job_where_everything_gpu_failed_is_failed(engine, tmp_path, monkeypatch):
    job_id, paths = _seed(engine, tmp_path, 2)
    _run(
        engine,
        job_id,
        paths,
        monkeypatch,
        [(False, "GPU encode failed: x", True), (False, "GPU encode failed: y", True)],
    )
    db = sessionmaker(bind=engine)()
    job = db.get(Job, job_id)
    assert job.status == JobStatus.FAILED
    assert gpu_failed_paths(job.settings) == paths
    db.close()


def test_a_non_gpu_failure_leaves_no_gpu_failed_list(engine, tmp_path, monkeypatch):
    job_id, paths = _seed(engine, tmp_path, 1)
    _run(engine, job_id, paths, monkeypatch, [(False, "Invalid argument", False)])
    db = sessionmaker(bind=engine)()
    job = db.get(Job, job_id)
    assert job.status == JobStatus.FAILED
    assert gpu_failed_paths(job.settings) == []
    assert "gpu_failed" not in (job.settings or "")
    db.close()
