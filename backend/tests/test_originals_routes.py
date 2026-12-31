"""The `/originals` routes: listing per library, and the catalogue, stats and Observatory side of
a restore. The file moves themselves are covered in test_originals_service.py."""

import os
from functools import partial
from types import SimpleNamespace

import pytest

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.file import File, FileStatus
from app.models.library import Library
from app.models.original import Backup
from app.services import job_files, originals, originals_catalogue


@pytest.fixture
def env(lib_env, tmp_path, monkeypatch):
    seen = SimpleNamespace(rescans=[], restores=[], renames=[])
    monkeypatch.setattr("app.services.stats.record_restore", lambda *a: seen.restores.append(a))
    monkeypatch.setattr(
        "app.services.observatory_data.follow_rename",
        lambda *a: seen.renames.append(a),
    )
    from app.api import originals as api

    def rescan(_db, row):
        seen.rescans.append(row.path)

    for name, model, stamp, dotted in (
        ("video", File, "transcoded_at", False),
        ("audio", AudioFile, "compressed_at", True),
    ):
        kind = api.KINDS[name]
        refresh = partial(originals_catalogue.refresh_rows, model, rescan, stamp, dotted)
        monkeypatch.setitem(
            api.KINDS, name, originals_catalogue.Kind(name, kind.library_model, refresh)
        )
    root = tmp_path / "lib"
    root.mkdir()

    def library(model):
        with lib_env.Session() as s:
            lib = model(name="L", path=str(root))
            s.add(lib)
            s.commit()
            return lib.id

    def file(name, data=b"original"):
        path = root / name
        path.write_bytes(data)
        return str(path)

    def back_up(kind, path, result=None):
        with lib_env.Session() as s:
            record = originals.back_up(s, kind, path)
            if result:
                originals.set_result(s, record, result)
            return record.id

    return SimpleNamespace(
        client=lib_env.client,
        db=lib_env.Session,
        root=root,
        library=library,
        file=file,
        back_up=back_up,
        seen=seen,
    )


def _entries(env, kind="video"):
    res = env.client.get(f"/api/originals?kind={kind}")
    assert res.status_code == 200
    return res.json()


def test_lists_records_with_sizes_and_savings_and_strays(env):
    env.library(Library)
    kept = env.back_up("video", env.file("a.mp4", b"0123456789"), env.file("a.mkv", b"0123"))
    removed = env.back_up("video", env.file("b.mp4", b"12345"))
    env.root.joinpath("_originals", "video", "stray.mp4").write_bytes(b"xx")
    body = _entries(env)
    by_name = {e["filename"]: e for e in body["entries"]}
    assert by_name["a.mp4"]["id"] == kept
    assert by_name["a.mp4"]["savings_bytes"] == 6
    assert by_name["a.mp4"]["replaced"] is True
    assert by_name["b.mp4"]["id"] == removed
    assert by_name["b.mp4"]["current_path"] is None
    assert by_name["b.mp4"]["replaced"] is False
    assert by_name["stray.mp4"]["id"] is None
    assert body["total_original_bytes"] == 17
    assert body["total_savings_bytes"] == 6
    assert _entries(env, "audio")["entries"] == []


def test_restore_repoints_the_results_row_and_refunds_stats(env):
    lib = env.library(Library)
    src = env.file("a.webm", b"0123456789")
    result = env.file("a.mkv", b"0123")
    record = env.back_up("video", src, result)
    with env.db() as s:
        s.add(
            File(
                library_id=lib,
                path=result,
                filename="a.mkv",
                extension="mkv",
                size=4,
                status=FileStatus.DONE,
            )
        )
        s.commit()
    res = env.client.post(f"/api/originals/{record}/restore", json={})
    assert res.status_code == 200, res.text
    with env.db() as s:
        row = s.query(File).one()
        assert (row.path, row.extension, row.status) == (src, "webm", "unknown")
    assert env.seen.rescans == [src]
    assert env.seen.restores == [("video", 10, 4)]
    assert env.seen.renames == [(result, src)]


def test_audio_restore_keeps_the_dotted_extension(env):
    lib = env.library(AudioLibrary)
    src = env.file("a.wav", b"0123456789")
    result = env.file("a.mp3", b"0123")
    record = env.back_up("audio", src, result)
    with env.db() as s:
        s.add(
            AudioFile(
                library_id=lib,
                path=result,
                filename="a.mp3",
                extension=".mp3",
                size=4,
                status=FileStatus.DONE,
            )
        )
        s.commit()
    assert env.client.post(f"/api/originals/{record}/restore", json={}).status_code == 200
    with env.db() as s:
        assert s.query(AudioFile).one().extension == ".wav"


def test_a_taken_name_answers_409_with_the_offer_and_numbered_accepts_it(env):
    env.library(Library)
    record = env.back_up("video", env.file("a.mp4"))
    env.file("a.mp4", b"another")
    res = env.client.post(f"/api/originals/{record}/restore", json={})
    assert res.status_code == 409
    assert res.json()["detail"] == {"name": "a.mp4", "suggestion": "a (1).mp4"}
    res = env.client.post(f"/api/originals/{record}/restore", json={"numbered": True})
    assert res.json()["path"] == str(env.root / "a (1).mp4")


def test_restore_all_takes_the_oldest_of_each_and_reports_taken_names(env):
    env.library(Library)
    first = env.back_up("video", env.file("a.mp4", b"first"))
    second = env.back_up("video", env.file("a.mp4", b"second"))
    other = env.back_up("video", env.file("b.mp4"))
    env.file("b.mp4", b"another")
    body = env.client.post(
        "/api/originals/restore-batch?kind=video", json={"ids": [second, other, first]}
    ).json()
    assert body["restored"] == 1
    assert env.root.joinpath("a.mp4").read_bytes() == b"first"
    assert [f["id"] for f in body["failed"]] == [second]
    assert body["taken"] == [{"id": other, "name": "b.mp4", "suggestion": "b (1).mp4"}]
    body = env.client.post(
        "/api/originals/restore-batch?kind=video", json={"ids": [other], "numbered": True}
    ).json()
    assert body["restored"] == 1


def test_delete_one_a_stray_and_a_whole_librarys(env):
    lib = env.library(Library)
    one = env.back_up("video", env.file("a.mp4"))
    env.back_up("video", env.file("b.mp4"))
    stray = env.root / "_originals" / "video" / "stray.mp4"
    stray.write_bytes(b"x")
    assert env.client.delete(f"/api/originals/{one}").status_code == 204
    res = env.client.request(
        "DELETE", "/api/originals/unrecorded", json={"kind": "video", "path": str(stray)}
    )
    assert res.status_code == 204
    assert env.client.delete(f"/api/originals/library/{lib}?kind=video").status_code == 204
    assert not os.path.exists(env.root / "_originals")
    with env.db() as s:
        assert s.query(Backup).count() == 0


def test_only_a_listed_stray_can_be_deleted_by_path(env):
    env.library(Library)
    live = env.file("a.mp4")
    res = env.client.request(
        "DELETE", "/api/originals/unrecorded", json={"kind": "video", "path": live}
    )
    assert res.status_code == 404
    assert os.path.exists(live)


@pytest.mark.parametrize("held", ["a.webm", "a.mkv"], ids=["the original's place", "the result"])
def test_a_file_a_job_is_working_on_cannot_be_restored_over(env, held):
    env.library(Library)
    original = env.file("a.webm")
    result = env.file("a.mkv", b"smaller")
    record = env.back_up("video", original, result)
    held = str(env.root / held)
    job_files.claim(7, "video", [job_files.ClaimedFile(1, held, 1)])

    one = env.client.post(f"/api/originals/{record}/restore", json={})
    many = env.client.post("/api/originals/restore-batch?kind=video", json={"ids": [record]})

    assert one.status_code == 409 and "already in a job" in one.json()["detail"]
    assert "already in a job" in many.json()["failed"][0]["error"]
    assert (env.root / "a.mkv").read_bytes() == b"smaller" and not os.path.exists(original)

    job_files.release(7)
    assert env.client.post(f"/api/originals/{record}/restore", json={}).status_code == 200
