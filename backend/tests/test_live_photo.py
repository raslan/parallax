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


def test_one_exiftool_call_for_many_photos(tmp_path, monkeypatch):
    photos = []
    for folder in ("a", "b", "c"):
        (tmp_path / folder).mkdir()
        photos.append(_touch(tmp_path / folder, "IMG_1.HEIC"))
        _touch(tmp_path / folder, "IMG_1.MOV")
    ids = {"IMG_1.HEIC": "A", "IMG_1.MOV": "A"}
    calls: list = []
    _fake_exiftool(monkeypatch, ids, calls)
    assert set(live_photo.find_clips(photos)) == set(photos)
    assert len(calls) == 1
