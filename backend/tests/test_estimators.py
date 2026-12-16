import json
import os
import shutil
import subprocess

import pytest

from app.models.file import File
from app.models.job import Job, JobStatus, JobType
from app.models.library import Library
from app.services import estimators, scanner

H264 = """
[trace_headers @ 0x1] 20          pic_init_qp_minus26                                     00100 = 2
[trace_headers @ 0x1] 30          slice_qp_delta                                              1 = 0
[trace_headers @ 0x1] 33          slice_qp_delta                                      000010010 = 9
[trace_headers @ 0x1] 20          some_other_field                                          0001 = 1
"""
HEVC = """
[trace_headers @ 0x1] 27          init_qp_minus26                                             1 = 0
[trace_headers @ 0x1] 24          slice_qp_delta                                        0001110 = 7
[trace_headers @ 0x1] 51          slice_qp_delta                                      000010010 = 9
"""
VP9 = """
[trace_headers @ 0x1] 111         base_q_idx                                           00101000 = 40
[trace_headers @ 0x1] 49          base_q_idx                                       10000100 = 132
"""


def test_the_quantizer_is_read_from_each_codecs_own_header_fields():
    assert estimators.parse_qp(H264, "h264") == (28 + 37) / 2  # 26 + 2 + 0, 26 + 2 + 9
    assert estimators.parse_qp(HEVC, "hevc") == (33 + 35) / 2  # 26 + 0 + 7, 26 + 0 + 9
    assert estimators.parse_qp(VP9, "vp9") == 86.0
    assert estimators.parse_qp(VP9, "av1") == 86.0


def test_a_stream_with_no_reader_or_no_headers_has_no_quantizer():
    assert estimators.parse_qp(VP9, "mpeg4") is None
    assert estimators.parse_qp("nothing useful", "h264") is None


def test_the_packet_share_counts_packets_above_a_floor_per_pixel():
    floor = estimators.PACKET_FLOOR * 100 * 100
    sizes = "\n".join(str(int(n)) for n in (floor * 2, floor * 2, floor / 4, floor * 3))
    assert estimators.parse_packet_share(sizes, 100, 100) == 0.75
    assert estimators.parse_packet_share("", 100, 100) is None
    assert estimators.parse_packet_share("5", 0, 100) is None


def test_a_long_file_is_sampled_in_three_windows_and_a_short_one_whole():
    assert estimators._windows(None) == [None]
    assert estimators._windows(60.0) == [None]
    starts = estimators._windows(1000.0)
    assert starts == [185.0, 485.0, 785.0]


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="needs ffmpeg")
@pytest.mark.parametrize("encoder,codec", [("libx264", "h264"), ("libx265", "hevc")])
def test_a_generated_clip_is_measured(tmp_path, encoder, codec):
    clip = tmp_path / "c.mp4"
    made = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi"]
        + [
            "-i",
            "testsrc2=size=160x120:rate=25:duration=2",
            "-c:v",
            encoder,
            "-crf",
            "30",
            str(clip),
        ],
        capture_output=True,
        check=False,
    )
    if made.returncode != 0:
        pytest.skip(f"no {encoder} in this ffmpeg")

    qp, share = estimators.measure(str(clip), codec, 160, 120, 2.0)

    assert qp is not None and 10 < qp < 52
    assert share is not None and 0 < share <= 1


def _library(factory, root, names):
    db = factory()
    lib = Library(name="v", path=str(root))
    db.add(lib)
    db.commit()
    ids = {}
    for name in names:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x")
        row = File(library_id=lib.id, path=str(path), filename=path.name, codec_name="h264")
        db.add(row)
        db.commit()
        ids[name] = row.id
    job = Job(type=JobType.COMPRESS_ESTIMATORS, status=JobStatus.PENDING, library_id=lib.id)
    db.add(job)
    db.commit()
    out = (lib.id, job.id, ids)
    db.close()
    return out


def test_the_job_measures_only_what_is_missing_inside_the_scope(fs_db, tmp_path, monkeypatch):
    seen = []

    def fake(path, *rest):
        seen.append(os.path.basename(path))
        return 30.0, 0.5

    monkeypatch.setattr(estimators, "measure", fake)
    monkeypatch.setattr(estimators, "SessionLocal", fs_db)
    lib_id, job_id, ids = _library(fs_db, tmp_path / "lib", ["a.mp4", "sub/b.mp4", "sub/c.mp4"])
    with fs_db() as db:
        db.get(File, ids["sub/c.mp4"]).estimator_version = estimators.ESTIMATOR_VERSION
        db.commit()

    estimators.run_estimators_job(job_id, lib_id, (str(tmp_path / "lib" / "sub"), True))

    assert seen == ["b.mp4"]
    with fs_db() as db:
        b = db.get(File, ids["sub/b.mp4"])
        assert (b.qp_mean, b.packet_share, b.estimator_version) == (30.0, 0.5, 1)
        assert db.get(File, ids["a.mp4"]).estimator_version is None
        job = db.get(Job, job_id)
        assert (job.status, job.total_files, job.processed_files) == (JobStatus.COMPLETED, 1, 1)


def test_an_unreadable_file_is_stamped_with_nulls_so_it_is_not_tried_again(
    fs_db, tmp_path, monkeypatch
):
    monkeypatch.setattr(estimators, "measure", lambda *a: (None, None))
    monkeypatch.setattr(estimators, "SessionLocal", fs_db)
    lib_id, job_id, ids = _library(fs_db, tmp_path / "lib", ["a.mp4"])

    estimators.run_estimators_job(job_id, lib_id, None)

    with fs_db() as db:
        row = db.get(File, ids["a.mp4"])
        assert (row.qp_mean, row.packet_share, row.estimator_version) == (None, None, 1)


def test_a_changed_file_forgets_its_measurement(fs_db, tmp_path):
    lib_id, _, ids = _library(fs_db, tmp_path / "lib", ["a.mp4"])
    with fs_db() as db:
        row = db.get(File, ids["a.mp4"])
        row.size, row.file_mtime = 100, 5.0
        row.qp_mean, row.packet_share, row.estimator_version = 30.0, 0.5, 1

        scanner.forget_estimators_if_changed(row, {"size": 100, "file_mtime": 5.0})
        assert row.estimator_version == 1

        scanner.forget_estimators_if_changed(row, {"size": 101, "file_mtime": 5.0})
        assert (row.qp_mean, row.packet_share, row.estimator_version) == (None, None, None)


def test_the_route_queues_the_job_and_refuses_a_second_one(lib_env, tmp_path):
    from app.services.library_folders import attach_folder

    root = tmp_path / "m"
    root.mkdir()
    with lib_env.Session() as s:
        lib = Library(name="M", path=str(root))
        s.add(lib)
        attach_folder(s, lib)
        s.commit()
        lib_id = lib.id
    url = f"/api/libraries/{lib_id}/measure-estimators"
    assert lib_env.client.post(url).status_code == 422
    with lib_env.Session() as s:
        s.add(File(library_id=lib_id, path=str(root / "a.mp4"), filename="a.mp4"))
        s.commit()

    first = lib_env.client.post(url)

    assert first.status_code == 202 and first.json()["job_id"]
    assert lib_env.enqueued[-1][1] == "run_estimators_job"
    assert lib_env.client.post(url).status_code == 409
    assert lib_env.client.post("/api/libraries/999/measure-estimators").status_code == 404
    assert lib_env.client.post(url + "?folder=../x").status_code in (400, 409)


def test_the_catalogue_flags_and_serves_the_measurement(lib_env, tmp_path):
    from app.services.library_folders import attach_folder

    root = tmp_path / "m"
    root.mkdir()
    with lib_env.Session() as s:
        lib = Library(name="M", path=str(root))
        s.add(lib)
        attach_folder(s, lib)
        s.commit()
        folder_id = lib.folder_id
        s.add(
            File(
                library_id=lib.id,
                path=str(root / "a.mp4"),
                filename="a.mp4",
                qp_mean=31.5,
                packet_share=0.4,
                estimator_version=1,
            )
        )
        s.add(File(library_id=lib.id, path=str(root / "b.mp4"), filename="b.mp4"))
        s.commit()

    rows = lib_env.client.get("/api/catalogue", params={"folder_id": folder_id}).json()
    by_name = {r["name"]: r for r in rows}
    assert "estimators" in by_name["a.mp4"]["has"] and "estimators" in by_name["b.mp4"]["missing"]

    heavy = lib_env.client.get(
        "/api/catalogue/heavy",
        params={"folder_id": folder_id, "kind": "video", "fields": "qp_mean,packet_share"},
    ).json()
    assert [(r["qp_mean"], r["packet_share"]) for r in heavy if "qp_mean" in r] == [(31.5, 0.4)]
    assert json.dumps(heavy)
