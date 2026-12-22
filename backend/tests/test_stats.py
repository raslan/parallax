from datetime import datetime, timedelta

from app.models.library import Library
from app.models.stats import StatEvent
from app.services import stats as stats_service


def _event(db, **kw):
    defaults = dict(kind="compress", media="video", status="completed", files=1)
    defaults.update(kw)
    db.add(StatEvent(**defaults))
    db.flush()


def test_summary_counts_bytes_from_unfinished_jobs_but_not_their_files(db):
    _event(db, bytes_in=1000, bytes_out=400, files=2)
    _event(db, bytes_in=500, bytes_out=500)
    _event(db, status="cancelled", bytes_in=300, bytes_out=100, files=7)
    s = stats_service.summary(db)
    assert s["jobs"] == 3
    assert s["jobs_completed"] == 2
    assert s["bytes_saved"] == 800
    assert s["files"] == 3


def test_growth_is_negative_savings(db):
    _event(db, bytes_in=100, bytes_out=150)
    assert stats_service.summary(db)["bytes_saved"] == -50


def test_events_without_sizes_save_nothing(db):
    _event(db, kind="scan", bytes_in=None, bytes_out=None)
    assert stats_service.summary(db)["bytes_saved"] == 0


def test_days_window_excludes_old_events(db):
    _event(db, ts=datetime.utcnow() - timedelta(days=40), bytes_in=100, bytes_out=0)
    _event(db, bytes_in=10, bytes_out=0)
    assert stats_service.summary(db, 30)["bytes_saved"] == 10
    assert stats_service.summary(db, None)["bytes_saved"] == 110


def test_timeseries_buckets_by_day_and_month(db):
    _event(db, ts=datetime(2026, 5, 3, 10), bytes_in=10, bytes_out=0)
    _event(db, ts=datetime(2026, 5, 3, 22), bytes_in=20, bytes_out=0)
    _event(db, ts=datetime(2026, 6, 1, 9), bytes_in=5, bytes_out=0)
    daily = stats_service.timeseries(db, "day", None)
    assert [(p["t"], p["bytes_saved"], p["jobs"]) for p in daily] == [
        ("2026-05-03", 30, 2),
        ("2026-06-01", 5, 1),
    ]
    monthly = stats_service.timeseries(db, "month", None)
    assert [p["t"] for p in monthly] == ["2026-05-01", "2026-06-01"]


def test_timeseries_cuts_days_in_the_callers_timezone(db):
    _event(db, ts=datetime(2026, 5, 3, 2, 30), bytes_in=10, bytes_out=0)
    assert [p["t"] for p in stats_service.timeseries(db, "day", None)] == ["2026-05-03"]
    assert [p["t"] for p in stats_service.timeseries(db, "day", None, 300)] == ["2026-05-02"]
    _event(db, ts=datetime(2026, 5, 3, 20, 0), bytes_in=10, bytes_out=0)
    east = stats_service.timeseries(db, "day", None, -600)
    assert [p["t"] for p in east] == ["2026-05-03", "2026-05-04"]


def test_breakdown_orders_biggest_savers_first(db):
    _event(db, kind="compress", bytes_in=100, bytes_out=10)
    _event(db, kind="audio_compress", media="audio", bytes_in=1000, bytes_out=100)
    _event(db, kind="scan", bytes_in=None, bytes_out=None)
    assert [r["key"] for r in stats_service.breakdown(db, "kind")] == [
        "audio_compress",
        "compress",
        "scan",
    ]
    assert {r["key"] for r in stats_service.breakdown(db, "media")} == {"video", "audio"}


def test_clear_removes_every_event(db):
    _event(db)
    _event(db)
    assert stats_service.clear(db) == 2
    assert stats_service.summary(db)["jobs"] == 0


def test_events_survive_deleting_a_library(db):
    lib = Library(name="x", path="/tmp/x")
    db.add(lib)
    _event(db, bytes_in=10, bytes_out=0)
    db.delete(lib)
    db.flush()
    assert stats_service.summary(db)["bytes_saved"] == 10


def test_stat_event_has_no_file_or_library_columns():
    columns = set(StatEvent.__table__.columns.keys())
    assert not columns & {"path", "filename", "url", "library_id", "library_name", "file_id"}


def test_restore_cancels_the_matching_savings_without_counting_a_job(db, monkeypatch):
    _event(db, bytes_in=1000, bytes_out=400)
    monkeypatch.setattr(stats_service, "SessionLocal", lambda: _Keep(db))
    stats_service.record_restore("video", 1000, 400)
    s = stats_service.summary(db)
    assert s["bytes_saved"] == 0
    assert s["bytes_in"] == 0 and s["bytes_out"] == 0
    assert s["jobs"] == 1
    assert stats_service.breakdown(db) == [
        {"key": "compress", "jobs": 1, "files": 1, "bytes_saved": 600}
    ]
    assert sum(r["jobs"] for r in stats_service.timeseries(db)) == 1


def test_restore_without_a_current_file_records_nothing(db):
    stats_service.record_restore("video", 1000, None)
    assert stats_service.summary(db)["bytes_saved"] == 0


class _Keep:
    def __init__(self, db):
        self._db = db

    def __getattr__(self, name):
        return getattr(self._db, name)

    def commit(self):
        self._db.flush()

    def close(self):
        pass


def test_removal_counts_as_savings_and_restore_without_current_file_undoes_it(db, monkeypatch):
    monkeypatch.setattr(stats_service, "SessionLocal", lambda: _Keep(db))
    stats_service.record_removal("video", 3, 900)
    s = stats_service.summary(db)
    assert (s["bytes_saved"], s["files"], s["jobs_completed"]) == (900, 3, 1)
    assert stats_service.breakdown(db)[0]["key"] == "delete"
    stats_service.record_removal("video", 0, 0)
    assert stats_service.summary(db)["jobs"] == 1
    stats_service.record_restore("video", 300, None)
    assert stats_service.summary(db)["bytes_saved"] == 600


def test_a_finished_subtitle_search_records_no_stat_event(fs_db):
    from app.models.job import Job, JobStatus, JobType

    db = fs_db()
    job = Job(type=JobType.SUBTITLE_SEARCH, status=JobStatus.COMPLETED, total_files=3)
    db.add(job)
    db.commit()
    job_id = job.id
    stats_service.record_finished_job(job_id)
    assert db.query(StatEvent).count() == 0
    db.close()


def test_image_compress_is_credited_but_image_upscale_is_not(fs_db, monkeypatch):
    from app.models.job import Job, JobStatus, JobType

    monkeypatch.setattr(stats_service, "SessionLocal", fs_db)
    db = fs_db()
    compress = Job(type=JobType.IMAGE_COMPRESS, status=JobStatus.COMPLETED, total_files=1)
    upscale = Job(type=JobType.IMAGE_UPSCALE, status=JobStatus.COMPLETED, total_files=1)
    db.add_all([compress, upscale])
    db.commit()
    compress_id, upscale_id = compress.id, upscale.id
    stats_service.note_bytes(compress_id, 1000, 400)
    stats_service.record_finished_job(compress_id)
    stats_service.record_finished_job(upscale_id)
    events = db.query(StatEvent).all()
    assert len(events) == 1
    assert events[0].media == "image" and events[0].bytes_in == 1000
    assert events[0].bytes_out == 400
    db.close()


def test_a_failed_file_is_not_credited_as_processed_work(fs_db, monkeypatch):
    import json

    from app.models.job import Job, JobStatus, JobType

    monkeypatch.setattr(stats_service, "SessionLocal", fs_db)
    db = fs_db()
    results = [{"ok": True}, {"ok": False}, {"ok": True}]
    job = Job(
        type=JobType.COMPRESS,
        status=JobStatus.COMPLETED,
        processed_files=3,
        settings=json.dumps({"results": results}),
    )
    db.add(job)
    db.commit()
    stats_service.record_finished_job(job.id)
    assert db.query(StatEvent).one().files == 2
    db.close()


def test_automatic_saves_count_as_subtitle_downloads(db, monkeypatch):
    import json

    from app.models.job import Job, JobStatus, JobType

    monkeypatch.setattr(stats_service, "SessionLocal", lambda: _Keep(db))
    saved = {
        "results": {"a": {"outcome": "saved"}, "b": {"outcome": "left"}, "c": {"outcome": "saved"}}
    }
    one = Job(type=JobType.SUBTITLE_SEARCH, status=JobStatus.COMPLETED, settings=json.dumps(saved))
    none = Job(
        type=JobType.SUBTITLE_SEARCH,
        status=JobStatus.COMPLETED,
        settings=json.dumps({"results": {"a": {"outcome": "left"}}}),
    )
    db.add_all([one, none])
    db.commit()
    ids = [one.id, none.id]
    for i in ids:
        stats_service.record_finished_job(i)
    [event] = db.query(StatEvent).all()
    assert (event.kind, event.files, event.status) == (
        JobType.SUBTITLE_DOWNLOAD,
        2,
        JobStatus.COMPLETED,
    )
