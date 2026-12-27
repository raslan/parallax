import pytest
from sqlalchemy.orm import sessionmaker

from app.models.file import File
from app.models.library import Library


def _library(db, tmp_path, name, durations):
    lib = Library(name=name, path=str(tmp_path / name))
    db.add(lib)
    db.commit()
    ids = []
    for i, duration in enumerate(durations):
        f = File(
            library_id=lib.id,
            path=str(tmp_path / name / f"{name}{i}.mkv"),
            filename=f"{name}{i}.mkv",
            extension="mkv",
            size=1,
            duration=duration,
        )
        db.add(f)
        db.commit()
        ids.append(f.id)
    return ids


@pytest.fixture
def seeded(engine, tmp_path, monkeypatch):
    monkeypatch.setattr("app.api.toolbox.SessionLocal", sessionmaker(bind=engine))
    db = sessionmaker(bind=engine)()
    first = _library(db, tmp_path, "a", [120.0, 5.0])
    second = _library(db, tmp_path, "b", [60.0])
    db.close()
    return first, second


def test_a_negative_trim_is_refused(client, seeded):
    (long_one, _short), _ = seeded
    r = client.post("/api/toolbox/start", json={"file_ids": [long_one], "trim_start": -1})
    assert r.status_code == 422


def test_a_trim_that_leaves_nothing_names_the_file(client, seeded):
    (_long, short), _ = seeded
    r = client.post(
        "/api/toolbox/start", json={"file_ids": [short], "trim_start": 3.0, "trim_end": 3.0}
    )
    assert r.status_code == 422
    assert "a1.mkv" in r.json()["detail"]


def test_repair_audio_is_a_fix_of_its_own(client, seeded, monkeypatch):
    queued = []

    async def fake_enqueue(job_id, fn, *args):
        queued.append(args)

    monkeypatch.setattr("app.api.toolbox.enqueue", fake_enqueue)
    (long_one, _short), _ = seeded
    r = client.post("/api/toolbox/start", json={"file_ids": [long_one], "repair_audio": True})
    assert r.status_code == 200
    assert any(isinstance(arg, dict) and arg["repair_audio"] is True for arg in queued[0])


def test_files_from_two_libraries_are_refused(client, seeded):
    (long_one, _), (other,) = seeded
    r = client.post("/api/toolbox/start", json={"file_ids": [long_one, other], "faststart": True})
    assert r.status_code == 422
    assert "one library" in r.json()["detail"]
