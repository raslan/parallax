import os

import pytest

import app.services.common as common


def test_temp_sibling_path_uses_source_dir_when_scratch_not_mounted(monkeypatch, tmp_path):
    monkeypatch.setattr(common, "SCRATCH_DIR", str(tmp_path / "does-not-exist"))

    src = str(tmp_path / "movie.mp4")
    result = common.temp_sibling_path(src, ".mp4", "compressing")

    assert os.path.dirname(result) == str(tmp_path)
    assert os.path.basename(result).startswith(".compressing-")
    assert result.endswith(".mp4")


def test_temp_sibling_path_uses_scratch_dir_when_mounted(monkeypatch, tmp_path):
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    monkeypatch.setattr(common, "SCRATCH_DIR", str(scratch))

    src = str(tmp_path / "media" / "movie.mp4")
    result = common.temp_sibling_path(src, ".mp4", "compressing")

    assert os.path.dirname(result) == str(scratch)
    assert os.path.basename(result).startswith(".compressing-")
    assert result.endswith(".mp4")


def test_temp_sibling_path_names_stay_collision_free_across_calls(monkeypatch, tmp_path):
    # Different source files land on the *same* filename in the shared scratch
    # dir (name is keyed by pid+tid, not source path) — that's expected and
    # safe since one worker thread only ever has one file in flight at a time.
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    monkeypatch.setattr(common, "SCRATCH_DIR", str(scratch))

    a = common.temp_sibling_path(str(tmp_path / "a" / "one.mp4"), ".mp4", "compressing")
    b = common.temp_sibling_path(str(tmp_path / "b" / "two.mp4"), ".mp4", "compressing")

    assert a == b


# --- library_overlap ----------------------------------------------------------


@pytest.mark.parametrize(
    "path,expected",
    [
        ("/media/movies", "/media/movies"),  # the same folder
        ("/media/movies/", "/media/movies"),  # trailing slash
        ("/media/movies/./", "/media/movies"),
        ("/media/movies/action", "/media/movies"),  # inside an existing library
        ("/media", "/media/movies"),  # around an existing library
        ("/", "/media/movies"),
        ("/media/movies2", None),  # a name prefix is not a parent
        ("/media/music", None),
        ("/other", None),
    ],
)
def test_library_overlap(path, expected):
    from app.services.common import library_overlap

    assert library_overlap(["/media/movies"], path) == expected


def test_library_overlap_follows_symlinks(tmp_path):
    from app.services.common import library_overlap

    real = tmp_path / "real"
    real.mkdir()
    link = tmp_path / "link"
    link.symlink_to(real)

    assert library_overlap([str(real)], str(link)) == str(real)


def test_library_overlap_with_no_libraries():
    from app.services.common import library_overlap

    assert library_overlap([], "/anything") is None


def test_kill_on_cancel_stops_a_silent_child_without_waiting_for_its_output():
    import subprocess
    import time

    from app.services.common import clear_cancel, kill_on_cancel, request_cancel

    job_id = 987001
    proc = subprocess.Popen(["sleep", "60"], stdout=subprocess.PIPE)
    started = time.monotonic()
    try:
        with kill_on_cancel(proc, job_id, interval=0.05):
            request_cancel(job_id)
            proc.wait(timeout=10)  # a silent child: only the watchdog can end it
        assert proc.returncode != 0
        assert time.monotonic() - started < 10
    finally:
        clear_cancel(job_id)
        if proc.poll() is None:
            proc.kill()


def test_kill_on_cancel_leaves_a_child_alone_when_nothing_is_cancelled():
    import subprocess

    from app.services.common import kill_on_cancel

    proc = subprocess.Popen(["sleep", "0.3"])
    with kill_on_cancel(proc, 987002, interval=0.05):
        proc.wait(timeout=10)
    assert proc.returncode == 0


def test_kill_on_cancel_takes_a_callable_too():
    import subprocess

    from app.services.common import kill_on_cancel

    proc = subprocess.Popen(["sleep", "60"])
    try:
        with kill_on_cancel(proc, lambda: True, interval=0.05):
            proc.wait(timeout=10)
        assert proc.returncode != 0
    finally:
        if proc.poll() is None:
            proc.kill()
