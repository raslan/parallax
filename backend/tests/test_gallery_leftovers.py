"""A failed or stopped yt-dlp gallery run removes its own unfinished files, and nothing else.

The real worker runs against real files; only gallery-dl is faked. The fake does what
yt-dlp does with the `print_to_file` option it is given: it reports each video's target
before writing anything for it.
"""

import json
import os
import sys
import threading
import time

import pytest

import app.services.gallery_dl as gallery_dl
from app.database import SessionLocal, init_db
from app.models.gallery_download import GalleryDownload, GalleryDownloadStatus
from app.schemas import GalleryOptions

_FAKE = """#!{python}
import json, os, sys, time

with open({plan!r}) as f:
    plan = json.load(f)
raw = next(a for a in sys.argv if a.startswith("extractor.ytdl.raw-options="))
asked = json.loads(raw.split("=", 1)[1]).get("print_to_file", {{}}).get("before_dl", [])
for video in plan["videos"]:
    for _, report in asked:
        line = {{"filename": video["target"], "format_id": video["format_id"]}}
        with open(report.replace("%%", "%"), "a") as f:
            f.write(json.dumps(line) + "\\n")
    for path in video["writes"]:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            f.write("new")
    if video["target"] in video["writes"]:
        print(video["target"], flush=True)  # gallery-dl prints each finished file
sys.stderr.write("[download][error] boom\\n")
sys.stderr.flush()
time.sleep(plan["hang"])
sys.exit(plan["exit"])
"""


@pytest.fixture
def lib(tmp_path, monkeypatch):
    """A base directory holding one channel folder, and the faked outside world."""
    monkeypatch.setattr(gallery_dl, "ensure_deno", lambda: None)
    monkeypatch.setattr(gallery_dl, "probe_ytdl_folder", lambda url, cookies: "Chan")
    folder = tmp_path / "lib" / "youtube" / "Chan"
    folder.mkdir(parents=True)
    return folder


def _video(folder, name, writes, *, format_id="303+251", ext="webm"):
    return {
        "target": str(folder / f"{name}.{ext}"),
        "format_id": format_id,
        "writes": [str(folder / w) for w in writes],
    }


def _put(folder, *names):
    for name in names:
        (folder / name).write_text("old")


def _seed(tmp_path, monkeypatch, videos, *, exit_code=1, hang=0):
    plan = tmp_path / "plan.json"
    plan.write_text(json.dumps({"videos": videos, "exit": exit_code, "hang": hang}))
    fake = tmp_path / "gallery-dl"
    fake.write_text(_FAKE.format(python=sys.executable, plan=str(plan)))
    fake.chmod(0o755)
    monkeypatch.setattr(gallery_dl, "_gallery_dl_argv_prefix", lambda: [str(fake)])

    init_db()
    base = str(tmp_path / "lib")
    opts = GalleryOptions(baseDir=base, useArchive=False)
    with SessionLocal() as s:
        row = GalleryDownload(
            url="ytdl:https://example.com/v/1", output_dir=base, options=opts.model_dump_json()
        )
        s.add(row)
        s.commit()
        return row.id


def _finish(row_id):
    with SessionLocal() as s:
        row = s.get(GalleryDownload, row_id)
        status = row.status
        s.delete(row)
        s.commit()
    return status


def _run(tmp_path, monkeypatch, videos, **kw):
    row_id = _seed(tmp_path, monkeypatch, videos, **kw)
    gallery_dl._run_gallery_sync(row_id, "")
    return _finish(row_id)


def _names(folder):
    return sorted(os.listdir(folder))


LEFTOVERS = [
    "Clip-a1.f303.webm",  # a finished piece that was never merged: no .part suffix
    "Clip-a1.f251.webm.part",
    "Clip-a1.f251.webm.ytdl",
    "Clip-a1.f251.webm.part-Frag7",
    "Clip-a1.f251.webm.part-Frag8.part",
    "Clip-a1.temp.webm",  # stopped in the middle of the merge
]


def test_failed_run_removes_its_own_unfinished_files(tmp_path, monkeypatch, lib):
    status = _run(tmp_path, monkeypatch, [_video(lib, "Clip-a1", LEFTOVERS)])

    assert status == GalleryDownloadStatus.FAILED
    assert _names(lib) == []


def test_single_format_and_audio_partials_are_removed(tmp_path, monkeypatch, lib):
    writes = ["Clip-a1.mp4.part", "Clip-a1.mp4.ytdl", "Clip-a1.mp4.part-Frag1"]
    _run(tmp_path, monkeypatch, [_video(lib, "Clip-a1", writes, format_id="18", ext="mp4")])

    assert _names(lib) == []


def test_files_that_existed_before_the_run_survive(tmp_path, monkeypatch, lib):
    old = ["Clip-a1.f303.webm", "Clip-a1.f251.webm.part", "Clip-a1.temp.webm"]
    _put(lib, *old)

    _run(tmp_path, monkeypatch, [_video(lib, "Clip-a1", ["Clip-a1.f251.webm.ytdl"])])

    assert _names(lib) == sorted(old)
    assert all((lib / n).read_text() == "old" for n in old)


def test_files_the_run_cannot_claim_survive(tmp_path, monkeypatch, lib):
    # All of these appear while the run is going, next to its own leftovers.
    strangers = [
        "x.f1.mp4",  # somebody's own file that merely looks like a piece
        "Clip-a1.f1.mp4",  # a format this run never asked for
        "Clip-a1.en.vtt",
        "Clip-a1 (1).f303.webm",  # same title, another download
        "Clip-a1 (1).webm.part",
        "Clip-b2.f303.webm",
        "Clip-b2.webm.part",
    ]
    _run(tmp_path, monkeypatch, [_video(lib, "Clip-a1", ["Clip-a1.f303.webm", *strangers])])

    assert _names(lib) == sorted(strangers)


def test_pieces_stay_when_the_video_was_merged(tmp_path, monkeypatch, lib):
    # "keep video" leaves the pieces beside the finished file on purpose.
    writes = ["Clip-a1.f303.webm", "Clip-a1.f251.webm", "Clip-a1.mkv"]

    _run(tmp_path, monkeypatch, [_video(lib, "Clip-a1", writes)])

    assert _names(lib) == sorted(writes)


def test_a_thumbnail_does_not_count_as_the_merged_video(tmp_path, monkeypatch, lib):
    writes = ["Clip-a1.f303.webm", "Clip-a1.jpg"]

    _run(tmp_path, monkeypatch, [_video(lib, "Clip-a1", writes)])

    assert _names(lib) == ["Clip-a1.jpg"]


def test_a_dead_video_in_a_run_that_completes_is_swept(tmp_path, monkeypatch, lib):
    videos = [
        _video(lib, "Done-a1", ["Done-a1.webm"]),
        _video(lib, "Dead-b2", ["Dead-b2.f303.webm", "Dead-b2.f251.webm.part"]),
    ]

    status = _run(tmp_path, monkeypatch, videos, exit_code=0)

    assert status == GalleryDownloadStatus.COMPLETED
    assert _names(lib) == ["Done-a1.webm"]


def test_cancelled_run_is_swept(tmp_path, monkeypatch, lib):
    row_id = _seed(tmp_path, monkeypatch, [_video(lib, "Clip-a1", LEFTOVERS)], hang=60)
    worker = threading.Thread(target=gallery_dl._run_gallery_sync, args=(row_id, ""))
    worker.start()
    deadline = time.time() + 20
    while len(_names(lib)) < len(LEFTOVERS) and time.time() < deadline:
        time.sleep(0.05)
    assert _names(lib) == sorted(LEFTOVERS)

    gallery_dl.cancel_gallery(row_id)
    worker.join(timeout=30)

    assert _finish(row_id) == GalleryDownloadStatus.CANCELLED
    assert _names(lib) == []


def test_stalled_run_is_swept(tmp_path, monkeypatch, lib):
    monkeypatch.setattr(gallery_dl, "_STALL_TIMEOUT", 1)

    status = _run(tmp_path, monkeypatch, [_video(lib, "Clip-a1", LEFTOVERS)], hang=60)

    assert status == GalleryDownloadStatus.FAILED
    assert _names(lib) == []


def test_a_video_another_running_download_is_writing_survives(tmp_path, monkeypatch, lib):
    video = _video(lib, "Clip-a1", ["Clip-a1.f251.webm.part"])

    with gallery_dl.leftover_sweep(str(tmp_path / "lib")) as other:
        with open(other, "w") as f:
            f.write(json.dumps({"filename": video["target"], "format_id": "303+251"}) + "\n")
        _run(tmp_path, monkeypatch, [video])
        assert _names(lib) == ["Clip-a1.f251.webm.part"]


def test_symlinked_folder_keeps_what_was_there_before(tmp_path, monkeypatch, lib):
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    _put(elsewhere, "Clip-a1.f303.webm")
    linked = tmp_path / "lib" / "youtube" / "Linked"
    linked.symlink_to(elsewhere)

    _run(tmp_path, monkeypatch, [_video(linked, "Clip-a1", ["Clip-a1.f251.webm.part"])])

    assert _names(elsewhere) == ["Clip-a1.f303.webm"]


@pytest.mark.skipif(os.geteuid() == 0, reason="root can list any folder")
def test_a_folder_that_could_not_be_listed_beforehand_is_left_alone(tmp_path, lib):
    # Without the "before" listing, an older file cannot be told from a new one.
    deeper = lib / "deeper"
    deeper.mkdir()
    _put(deeper, "Clip-a1.webm.part")
    lib.chmod(0)

    with gallery_dl.leftover_sweep(str(tmp_path / "lib")) as report:
        lib.chmod(0o755)
        with open(report, "w") as f:
            target = str(deeper / "Clip-a1.webm")
            f.write(json.dumps({"filename": target, "format_id": "18"}) + "\n")

    assert _names(deeper) == ["Clip-a1.webm.part"]


def test_nothing_outside_the_base_directory_is_touched(tmp_path, monkeypatch, lib):
    outside = tmp_path / "outside"

    _run(tmp_path, monkeypatch, [_video(outside, "Clip-a1", ["Clip-a1.f303.webm"])])

    assert _names(outside) == ["Clip-a1.f303.webm"]


def test_only_the_ytdl_backend_reports_its_targets():
    opts = GalleryOptions(baseDir="/media/g")
    cmd = gallery_dl.build_gallerydl_cmd(
        "https://v/1", opts, None, backend="ytdl", report_to="/tmp/50%/log"
    )
    raw = next(a for a in cmd if a.startswith("extractor.ytdl.raw-options="))
    # yt-dlp reads the report path as an output template, so `%` is doubled
    assert json.loads(raw.split("=", 1)[1])["print_to_file"] == {
        "before_dl": [["%(.{filename,format_id})j", "/tmp/50%%/log"]]
    }
    native = gallery_dl.build_gallerydl_cmd("https://v/1", opts, None)
    assert not any("print_to_file" in a for a in native)
