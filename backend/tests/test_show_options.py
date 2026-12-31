import asyncio
import json
import os
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.models.download import Download, DownloadStatus
from app.models.show import Show, ShowSource
from app.services import artwork, show_listing, show_options, show_sync
from app.services.show_listing import Entry
from app.show_schemas import ShowDownloadOptions


def test_options_default_when_blob_empty():
    for blob in ("{}", ""):
        show = Show(name="A", folder="/x", options=blob)
        got = show_options.download_options(show)
        assert got == ShowDownloadOptions().model_dump()
    assert got["quality"] == "best" and got["embed_chapters"] is True


def test_options_read_from_the_show():
    blob = json.dumps({"quality": "720", "download_subs": True})
    show = Show(name="A", folder="/x", options=blob)
    got = show_options.download_options(show)
    assert got["quality"] == "720" and got["download_subs"] is True and got["codec"] == "auto"


def test_options_reject_unknown_keys():
    with pytest.raises(ValidationError):
        ShowDownloadOptions(quality="best", audio_only=True)


@pytest.fixture
def env(fs_db, monkeypatch):
    monkeypatch.setattr(show_sync, "SessionLocal", fs_db)
    monkeypatch.setattr(artwork, "generate_show_artwork", lambda *a, **k: [])
    show_sync._active.clear()
    show_sync._runs.clear()
    monkeypatch.setattr(
        show_listing,
        "list_entries",
        lambda url, *, shorts, live: [
            Entry("a", "Title a", "https://x.example/a", 1, 60.0, None, "Up", "videos")
        ],
    )

    async def fake(download_id, max_concurrent=2):
        with fs_db() as db:
            d = db.get(Download, download_id)
            path = os.path.join(d.output_dir, f"{d.title}.mp4")
            Path(path).write_bytes(b"clip")
            d.status, d.output_path = DownloadStatus.COMPLETED, path
            db.commit()

    monkeypatch.setattr(show_sync, "run_download", fake)
    return fs_db


@pytest.fixture
def show_id(env, tmp_path):
    folder = tmp_path / "Alpha"
    folder.mkdir()
    opts = {"quality": "480", "codec": "hevc", "download_subs": True, "sub_langs": "fr"}
    with env() as db:
        s = Show(name="Alpha", folder=str(folder), options=json.dumps(opts))
        s.sources.append(ShowSource(url="https://x.example/l", kind="playlist", title="P"))
        db.add(s)
        db.commit()
        return s.id


def _download_options(env):
    with env() as db:
        return json.loads(db.query(Download).first().options)


@pytest.mark.media
def test_sync_download_rows_carry_show_options(env, show_id):
    asyncio.run(show_sync.run_sync(show_id))
    got = _download_options(env)
    assert got["quality"] == "480" and got["codec"] == "hevc"
    assert got["download_subs"] is True and got["sub_langs"] == "fr"


@pytest.mark.media
def test_sync_download_rows_never_audio_only_or_trimmed(env, show_id):
    asyncio.run(show_sync.run_sync(show_id))
    got = _download_options(env)
    assert not got.get("audio_only")
    for key in ("trim_start", "trim_end", "cookies", "referer", "unmask_segments"):
        assert not got.get(key)


def test_changing_folder_does_not_move_files(client, tmp_path):
    old = tmp_path / "old"
    old.mkdir()
    (old / "keep.mp4").write_bytes(b"x")
    show = client.post("/api/shows", json={"name": "Moved", "folder": str(old)}).json()
    new = tmp_path / "new"
    r = client.patch(f"/api/shows/{show['id']}", json={"folder": str(new)})
    assert r.json()["folder"] == str(new)
    assert (old / "keep.mp4").exists() and not new.exists()
    client.delete(f"/api/shows/{show['id']}")


def test_patch_saves_options_and_rejects_unknown_keys(client, tmp_path):
    show = client.post("/api/shows", json={"name": "Opt", "folder": str(tmp_path)}).json()
    assert show["options"]["quality"] == "best"
    r = client.patch(f"/api/shows/{show['id']}", json={"options": {"quality": "1080"}})
    assert r.status_code == 200 and r.json()["options"]["quality"] == "1080"
    assert client.get(f"/api/shows/{show['id']}").json()["options"]["quality"] == "1080"
    bad = client.patch(f"/api/shows/{show['id']}", json={"options": {"audio_only": True}})
    assert bad.status_code == 422
    client.delete(f"/api/shows/{show['id']}")
