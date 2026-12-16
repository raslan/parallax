import pytest
from sqlalchemy.orm import sessionmaker

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary


@pytest.fixture
def seeded(engine, tmp_path):
    Session = sessionmaker(bind=engine)
    db = Session()
    lib = AudioLibrary(name="L", path=str(tmp_path))
    db.add(lib)
    db.commit()

    def mk(name: str) -> int:
        p = tmp_path / name
        p.write_bytes(b"data")
        row = AudioFile(
            library_id=lib.id,
            path=str(p),
            filename=name,
            extension=".mp3",
            size=4,
        )
        db.add(row)
        db.commit()
        return row.id

    ids = {"a": mk("a.mp3"), "b": mk("b.mp3"), "c": mk("c.mp3")}
    lib_id = lib.id
    db.close()
    return tmp_path, lib_id, ids


def _delete(client, lib_id, *file_ids):
    body = {"library_id": lib_id, "file_ids": list(file_ids)}
    return client.post("/api/audio-files/delete", json=body)


def test_delete_moves_to_originals(client, seeded, engine):
    tmp_path, lib, ids = seeded
    r = _delete(client, lib, ids["a"])
    assert r.status_code == 204
    assert not (tmp_path / "a.mp3").exists()
    assert (tmp_path / "_originals/audio/a.mp3").exists()

    Session = sessionmaker(bind=engine)
    db = Session()
    assert db.get(AudioFile, ids["a"]) is None
    db.close()


def test_delete_leaves_another_librarys_files_alone(client, seeded, engine):
    tmp_path, lib, ids = seeded
    r = client.post(
        "/api/audio-files/delete", json={"library_id": lib + 1000, "file_ids": [ids["b"]]}
    )
    assert r.status_code == 204
    assert (tmp_path / "b.mp3").exists()
    db = sessionmaker(bind=engine)()
    assert db.get(AudioFile, ids["b"]) is not None
    db.close()


def test_delete_needs_a_library(client, seeded):
    _tmp, _lib, ids = seeded
    r = client.post("/api/audio-files/delete", json={"file_ids": [ids["a"]]})
    assert r.status_code == 422


def test_delete_collision_takes_the_next_number(client, seeded):
    tmp_path, lib, ids = seeded
    originals = tmp_path / "_originals" / "audio"
    originals.mkdir(parents=True)
    (originals / "c.mp3").write_bytes(b"old")

    r = _delete(client, lib, ids["c"])
    assert r.status_code == 204
    assert (originals / "c.mp3").read_bytes() == b"old"
    assert (originals / "c_1.mp3").exists()


def test_delete_skips_unknown_ids(client, seeded):
    _tmp, lib, ids = seeded
    r = _delete(client, lib, ids["a"], 999999)
    assert r.status_code == 204
