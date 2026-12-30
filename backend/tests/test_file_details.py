"""Everything ffprobe, exiftool and mkvmerge say about one catalogue file."""

import json
import subprocess

import pytest

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.file import File
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.services import file_details

OUTPUT = {
    "ffprobe": {"format": {"size": "10"}},
    "exiftool": [{"File:FileType": "MKV"}],
    "mkvmerge": {"attachments": [{"properties": {"uid": 4791532926264365430}}]},
}


@pytest.fixture
def tools(monkeypatch):
    """Records the commands run; a name in `broken` maps to what goes wrong with that tool."""
    commands, broken = {}, {}

    def run(cmd, **kwargs):
        name = cmd[0]
        commands[name] = cmd
        assert kwargs["timeout"] == 20
        problem = broken.get(name)
        if isinstance(problem, Exception):
            raise problem
        out = json.dumps(OUTPUT[name]) if problem is None else problem
        return subprocess.CompletedProcess(cmd, 1 if problem is not None else 0, out, "")

    monkeypatch.setattr(file_details.subprocess, "run", run)
    return commands, broken


def test_the_three_tools_answer(tools):
    found = file_details.read_details("/m/a.mkv", "video")
    assert found["ffprobe"] == {"data": OUTPUT["ffprobe"], "error": None}
    assert found["exiftool"] == {"data": OUTPUT["exiftool"][0], "error": None}
    # A browser rounds a whole number this long, so it travels as text.
    assert found["mkvmerge"]["data"]["attachments"][0]["properties"]["uid"] == "4791532926264365430"


@pytest.mark.parametrize(
    ("problem", "said"),
    [
        (subprocess.TimeoutExpired("exiftool", 20), "Took too long"),
        (FileNotFoundError(), "Not available"),
        ("not json", "Could not read this file"),
        ("[]", "Could not read this file"),
    ],
)
def test_one_tool_failing_leaves_the_others(tools, problem, said):
    tools[1]["exiftool"] = problem
    found = file_details.read_details("/m/a.mkv", "video")
    assert found["exiftool"] == {"data": None, "error": said}
    assert found["ffprobe"]["error"] is None
    assert found["mkvmerge"]["error"] is None


def test_mkvmerge_is_not_run_for_an_image(tools):
    assert set(file_details.read_details("/m/a.jpg", "image")) == {"ffprobe", "exiftool"}
    assert "mkvmerge" not in tools[0]


def test_a_name_starting_with_a_dash_is_never_an_option(tools):
    file_details.read_details("-delete_original.mkv", "video")
    for cmd in tools[0].values():
        assert cmd[-1] == "./-delete_original.mkv"


@pytest.mark.parametrize(
    ("kind", "library_model", "file_model"),
    [
        ("video", Library, File),
        ("audio", AudioLibrary, AudioFile),
        ("image", ImageLibrary, ImageFile),
    ],
)
def test_the_route_reads_the_file_of_that_kind(
    lib_env, tools, monkeypatch, kind, library_model, file_model
):
    monkeypatch.setattr("app.api.file_details.SessionLocal", lib_env.Session)
    path = lib_env.root / "f.bin"
    path.write_bytes(b"x")
    db = lib_env.Session()
    library = library_model(name="L", path=str(lib_env.root))
    db.add(library)
    db.flush()
    row = file_model(
        library_id=library.id, path=str(path), filename="f.bin", extension="bin", size=1
    )
    db.add(row)
    db.commit()
    file_id = row.id
    db.close()
    r = lib_env.client.get(f"/api/file-details/{kind}/{file_id}")
    assert r.status_code == 200
    assert r.json()["path"] == str(path)
    assert r.json()["tools"]["ffprobe"]["data"] == OUTPUT["ffprobe"]
    path.unlink()
    assert lib_env.client.get(f"/api/file-details/{kind}/{file_id}").status_code == 404
    assert lib_env.client.get(f"/api/file-details/{kind}/99999").status_code == 404
    assert lib_env.client.get(f"/api/file-details/other/{file_id}").status_code == 422
