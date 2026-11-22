import json
import os
import subprocess

import pytest

from app.services import exiftool_run, live_photo


def _touch(folder, name, data=b"x"):
    path = folder / name
    path.write_bytes(data)
    return str(path)


def _fake_exiftool(monkeypatch, ids, calls=None):
    """Fake the exiftool runner: ``ids`` maps a file's basename to its ContentIdentifier."""

    def run(cmd):
        if calls is not None:
            calls.append(cmd)
        entries = []
        for arg in cmd[cmd.index("--") + 1 :]:
            entry = {"SourceFile": arg}
            ident = ids.get(os.path.basename(arg))
            if ident:
                group = "Keys" if arg.lower().endswith(".mov") else "Apple"
                entry[f"{group}:ContentIdentifier"] = ident
            entries.append(entry)
        return json.dumps(entries)

    monkeypatch.setattr(live_photo, "_run", run)


def test_pairs_when_identifiers_match(tmp_path, monkeypatch):
    photo = _touch(tmp_path, "IMG_1.HEIC")
    clip = _touch(tmp_path, "IMG_1.MOV", b"12345")
    _fake_exiftool(monkeypatch, {"IMG_1.HEIC": "A", "IMG_1.MOV": "A"})
    assert live_photo.find_clips([photo]) == {photo: live_photo.ClipInfo(clip, 5, False)}
    assert live_photo.find_clip(photo) == live_photo.ClipInfo(clip, 5, False)


def test_pairs_case_insensitively(tmp_path, monkeypatch):
    photo = _touch(tmp_path, "img_1.heic")
    clip = _touch(tmp_path, "IMG_1.MOV")
    _fake_exiftool(monkeypatch, {"img_1.heic": "A", "IMG_1.MOV": "A"})
    assert live_photo.find_clips([photo])[photo].path == clip


def test_not_paired_when_ids_differ(tmp_path, monkeypatch):
    photo = _touch(tmp_path, "IMG_1.HEIC")
    _touch(tmp_path, "IMG_1.MOV")
    _fake_exiftool(monkeypatch, {"IMG_1.HEIC": "A", "IMG_1.MOV": "B"})
    assert live_photo.find_clips([photo]) == {}
    assert live_photo.find_clip(photo) is None


def test_not_paired_when_either_id_missing(tmp_path, monkeypatch):
    photo = _touch(tmp_path, "IMG_1.HEIC")
    _touch(tmp_path, "IMG_1.MOV")
    _fake_exiftool(monkeypatch, {"IMG_1.HEIC": "A"})
    assert live_photo.find_clips([photo]) == {}
    _fake_exiftool(monkeypatch, {"IMG_1.MOV": "A"})
    assert live_photo.find_clips([photo]) == {}


def test_mp4_with_same_stem_is_not_a_clip(tmp_path, monkeypatch):
    photo = _touch(tmp_path, "IMG_1.HEIC")
    _touch(tmp_path, "IMG_1.mp4")
    calls: list = []
    _fake_exiftool(monkeypatch, {"IMG_1.HEIC": "A", "IMG_1.mp4": "A"}, calls)
    assert live_photo.find_clips([photo]) == {}
    assert calls == []


def test_shared_when_two_photos_have_the_same_identifier(tmp_path, monkeypatch):
    heic = _touch(tmp_path, "IMG_1.HEIC")
    jpg = _touch(tmp_path, "IMG_1.jpg")
    clip = _touch(tmp_path, "IMG_1.MOV")
    _fake_exiftool(monkeypatch, {"IMG_1.HEIC": "A", "IMG_1.jpg": "A", "IMG_1.MOV": "A"})
    found = live_photo.find_clips([heic, jpg])
    assert found[heic].shared and found[jpg].shared
    assert found[heic].path == clip


def test_sibling_with_different_identifier_is_not_shared(tmp_path, monkeypatch):
    heic = _touch(tmp_path, "IMG_1.HEIC")
    _touch(tmp_path, "IMG_1.jpg")
    _touch(tmp_path, "IMG_1.MOV")
    _fake_exiftool(monkeypatch, {"IMG_1.HEIC": "A", "IMG_1.jpg": "B", "IMG_1.MOV": "A"})
    assert live_photo.find_clips([heic])[heic].shared is False


def test_exiftool_failure_returns_empty(tmp_path, monkeypatch):
    photo = _touch(tmp_path, "IMG_1.HEIC")
    _touch(tmp_path, "IMG_1.MOV")
    monkeypatch.setattr(live_photo, "_run", lambda cmd: None)
    assert live_photo.find_clips([photo]) == {}


def _raise(exc):
    def run(*args, **kwargs):
        raise exc

    return run


def _stdout(text):
    return lambda *args, **kwargs: subprocess.CompletedProcess(args, 0, stdout=text, stderr="")


@pytest.mark.parametrize(
    "fake",
    [
        _raise(FileNotFoundError("exiftool")),
        _raise(subprocess.TimeoutExpired("exiftool", 20)),
        _stdout(""),
        _stdout("  \n"),
        _stdout("not json"),
        _stdout("{}"),
    ],
    ids=["missing", "timeout", "empty", "whitespace", "not-json", "empty-object"],
)
def test_real_runner_failures_return_empty(tmp_path, monkeypatch, fake):
    photo = _touch(tmp_path, "IMG_1.HEIC")
    _touch(tmp_path, "IMG_1.MOV")
    monkeypatch.setattr(exiftool_run.subprocess, "run", fake)
    assert live_photo.find_clips([photo]) == {}
    assert live_photo.find_clip(photo) is None


def _many(tmp_path, n):
    """n paired photos spread one per folder; returns (photos, ids)."""
    photos = []
    for i in range(n):
        folder = tmp_path / f"f{i}"
        folder.mkdir()
        photos.append(_touch(folder, "IMG_1.HEIC"))
        _touch(folder, "IMG_1.MOV")
    return photos, {"IMG_1.HEIC": "A", "IMG_1.MOV": "A"}


def test_exiftool_reads_are_chunked_by_200_paths(tmp_path, monkeypatch):
    photos, ids = _many(tmp_path, 225)  # 450 candidate paths: photo + clip each
    calls: list = []
    _fake_exiftool(monkeypatch, ids, calls)
    assert set(live_photo.find_clips(photos)) == set(photos)
    assert len(calls) == 3


@pytest.mark.parametrize(("photos_n", "expected_calls"), [(100, 1), (101, 2)])
def test_chunk_boundary_is_200_paths(tmp_path, monkeypatch, photos_n, expected_calls):
    photos, ids = _many(tmp_path, photos_n)  # 200 / 202 paths
    calls: list = []
    _fake_exiftool(monkeypatch, ids, calls)
    live_photo.find_clips(photos)
    assert len(calls) == expected_calls


def test_a_failing_chunk_does_not_discard_the_others(tmp_path, monkeypatch):
    photos, ids = _many(tmp_path, 225)
    calls: list = []
    _fake_exiftool(monkeypatch, ids, calls)
    good = live_photo._run

    seen = []

    def flaky(cmd):
        seen.append(cmd)
        return None if len(seen) == 2 else good(cmd)  # the second chunk fails

    monkeypatch.setattr(live_photo, "_run", flaky)
    found = live_photo.find_clips(photos)
    assert 0 < len(found) < len(photos)
    assert len(seen) == 3


def _group_at_boundary(tmp_path):
    """99 plain pairs (198 paths) then a heic + jpg + mov group that would straddle the 200 mark."""
    others, ids = _many(tmp_path, 99)
    folder = tmp_path / "z_group"
    folder.mkdir()
    heic = _touch(folder, "IMG_9.HEIC")
    jpg = _touch(folder, "IMG_9.JPG")
    _touch(folder, "IMG_9.MOV")
    ids.update({"IMG_9.HEIC": "S", "IMG_9.JPG": "S", "IMG_9.MOV": "S"})
    return others, heic, jpg, ids


def test_a_group_is_never_split_across_chunks(tmp_path, monkeypatch):
    others, heic, jpg, ids = _group_at_boundary(tmp_path)
    calls: list = []
    _fake_exiftool(monkeypatch, ids, calls)
    found = live_photo.find_clips([*others, heic, jpg])
    assert found[heic].shared and found[jpg].shared
    group_calls = [c for c in calls if any(a.endswith("IMG_9.HEIC") for a in c)]
    assert len(group_calls) == 1
    assert all(any(a.endswith(n) for a in group_calls[0]) for n in ("IMG_9.JPG", "IMG_9.MOV"))


def test_a_failed_chunk_never_yields_an_unshared_clip_for_its_group(tmp_path, monkeypatch):
    others, heic, jpg, ids = _group_at_boundary(tmp_path)
    _fake_exiftool(monkeypatch, ids)
    good = live_photo._run

    def flaky(cmd):
        # Fail the chunk holding the group (and only that one).
        return None if any(a.endswith("IMG_9.JPG") for a in cmd) else good(cmd)

    monkeypatch.setattr(live_photo, "_run", flaky)
    # Only the heic is a candidate, so a split would have left its jpg sibling unread.
    found = live_photo.find_clips([*others, heic])
    assert heic not in found
    assert set(others) <= set(found)
