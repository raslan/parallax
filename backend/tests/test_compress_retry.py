"""run_compress_job under a GPU encode failure: a mostly-successful job keeps COMPLETED and
lists only the failed files; a job where everything failed is FAILED."""

from sqlalchemy.orm import sessionmaker

from app.models.file import File
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services.retry_cpu import gpu_failed_paths


def _seed(engine, tmp_path, n):
    Session = sessionmaker(bind=engine)
    db = Session()
    lib = Library(name="C", path=str(tmp_path))
    db.add(lib)
    db.commit()
    paths = []
    for i in range(n):
        p = tmp_path / f"v{i}.mkv"
        p.write_bytes(b"x")
        db.add(File(library_id=lib.id, path=str(p), filename=p.name, extension="mkv", size=1))
        paths.append(str(p))
    db.commit()
    job = Job(type=JobType.COMPRESS, status=JobStatus.PENDING, library_id=lib.id)
    db.add(job)
    db.commit()
    job_id = job.id
    db.close()
    return job_id, paths


def _run(engine, tmp_path, monkeypatch, paths, outcomes):
    """`outcomes` maps a path to `(ok, err, gpu_failed)` — the runner works the files from
    several threads, so an ordered iterator is not stable."""
    import app.services.compressor as c

    job_id, seeded_paths = paths
    monkeypatch.setattr(c, "SessionLocal", sessionmaker(bind=engine))
    monkeypatch.setattr(c, "_resolve_encoder", lambda codec: "h264_nvenc")
    monkeypatch.setattr(c, "_rescan_after_job", lambda *a, **k: None)
    monkeypatch.setattr(c, "note_bytes", lambda *a, **k: None)

    def fake_compress_one(path, *a, **kw):
        ok, err, gpu = outcomes[path]
        return ok, err, (path if ok else None), gpu

    monkeypatch.setattr(c, "_compress_one", fake_compress_one)
    c.run_compress_job(job_id, seeded_paths, "h264", 23, "medium", keep_original=False)
    return job_id


def test_a_mostly_successful_job_keeps_completed_and_lists_only_the_failures(
    engine, tmp_path, monkeypatch
):
    job_id, paths = _seed(engine, tmp_path, 3)
    jid = _run(
        engine,
        tmp_path,
        monkeypatch,
        (job_id, paths),
        {
            paths[0]: (True, None, False),
            paths[1]: (False, "GPU encode failed: boom", True),
            paths[2]: (True, None, False),
        },
    )
    db = sessionmaker(bind=engine)()
    job = db.get(Job, jid)
    assert job.status == JobStatus.COMPLETED
    assert job.error == "1 of 3 file(s) failed"
    assert gpu_failed_paths(job.settings) == [paths[1]]
    db.close()


def test_a_job_where_every_file_gpu_failed_is_failed(engine, tmp_path, monkeypatch):
    job_id, paths = _seed(engine, tmp_path, 2)
    jid = _run(
        engine,
        tmp_path,
        monkeypatch,
        (job_id, paths),
        {
            paths[0]: (False, "GPU encode failed: x", True),
            paths[1]: (False, "GPU encode failed: y", True),
        },
    )
    db = sessionmaker(bind=engine)()
    job = db.get(Job, jid)
    assert job.status == JobStatus.FAILED
    assert gpu_failed_paths(job.settings) == paths
    db.close()
