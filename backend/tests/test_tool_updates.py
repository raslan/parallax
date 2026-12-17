import logging
import os

import pytest

from app.services import download_common, gallery_dl_install, tool_updates, ytdlp


@pytest.fixture
def tool(monkeypatch):
    """One fake tool: set `installed` and `latest`; an exception as `latest` is raised."""
    state = {"installed": "1", "latest": "1", "installs": 0}

    def latest(_channel):
        if isinstance(state["latest"], Exception):
            raise state["latest"]
        return state["latest"]

    def install(_channel):
        state["installs"] += 1
        state["installed"] = state["latest"]

    fake = tool_updates.Tool(lambda _: state["installed"], latest, install)
    monkeypatch.setattr(tool_updates, "TOOLS", {"node": fake})
    monkeypatch.setattr(tool_updates, "_channel", lambda: "stable")
    monkeypatch.setattr(tool_updates, "_found", {})
    monkeypatch.setattr(tool_updates, "_failing", set())
    return state


def _available():
    return tool_updates.status()[0][0].update_available


def test_update_downloads_only_when_there_is_something_newer(tool):
    assert tool_updates.update("node") is False
    tool["latest"] = "2"
    assert tool_updates.update("node") is True
    assert tool["installs"] == 1
    assert not _available()


def test_check_reports_a_newer_version_without_installing(tool):
    tool["latest"] = "2"
    tool_updates.check()
    assert _available()
    assert tool["installs"] == 0


def test_a_channel_change_drops_the_old_answer(tool, monkeypatch):
    tool["latest"] = "2"
    tool_updates.check()
    monkeypatch.setattr(tool_updates, "_channel", lambda: "nightly")
    assert not _available()


def test_offline_warns_once_and_says_when_it_recovers(tool, caplog):
    tool["latest"] = OSError("no network")
    with caplog.at_level(logging.INFO, logger=tool_updates.logger.name):
        tool_updates.check()
        tool_updates.check()
        tool["latest"] = "1"
        tool_updates.check()
    assert [r.levelname for r in caplog.records] == ["WARNING", "INFO"]
    assert not _available()


def test_route_answers_from_the_last_check(client, tool):
    tool["latest"] = "2"
    tool_updates.check()
    body = client.get("/api/tool-updates").json()
    assert body["tools"] == [
        {"id": "node", "installed": "1", "latest": "2", "update_available": True}
    ]
    assert body["checked_at"]


def test_gallery_install_records_the_commit_it_built(tmp_path, monkeypatch):
    seen = {}

    def fake_run(cmd, **kw):
        seen["cmd"] = cmd
        os.makedirs(cmd[cmd.index("--target") + 1])

    monkeypatch.setattr(gallery_dl_install, "GALLERY_DL_DIR", str(tmp_path))
    monkeypatch.setattr(gallery_dl_install, "GALLERY_DL_PKG_DIR", str(tmp_path / "site"))
    monkeypatch.setattr(download_common.subprocess, "run", fake_run)
    assert gallery_dl_install.installed_version() is None

    gallery_dl_install.install_gallerydl("abcdef0123456789")

    assert gallery_dl_install.gallery_dl_spec("abcdef0123456789") in seen["cmd"]
    assert not any("yt-dlp" in a for a in seen["cmd"])
    assert gallery_dl_install.installed_version() == "abcdef0123"
    assert sorted(p.name for p in tmp_path.iterdir()) == ["site"]


@pytest.fixture
def shared_ytdlp(tmp_path, monkeypatch):
    """A fake pip and release page. `latest` is per channel; returns the pip requirements."""
    latest = {"stable": "2026.12.12", "nightly": "2026.12.14.235905"}
    specs: list[str] = []

    def fake_run(cmd, **kw):
        specs.append(cmd[-1])
        package = os.path.join(cmd[cmd.index("--target") + 1], "yt_dlp")
        os.makedirs(package)
        with open(os.path.join(package, "version.py"), "w") as f:
            f.write(f"__version__ = '{cmd[-1].split('==')[1].removesuffix('.dev0')}'\n")

    monkeypatch.setattr(ytdlp, "_ROOT", str(tmp_path))
    monkeypatch.setattr(ytdlp, "latest_version", lambda channel: latest[channel])
    monkeypatch.setattr(download_common.subprocess, "run", fake_run)
    return latest, specs


def test_ytdlp_installs_the_exact_release_of_the_channel(shared_ytdlp):
    _, specs = shared_ytdlp
    assert ytdlp.installed_version() is None
    ytdlp.install_ytdlp("stable")
    assert ytdlp.installed_version() == "2026.12.12"
    ytdlp.install_ytdlp("nightly")
    assert ytdlp.installed_version() == "2026.12.14.235905"
    assert specs == [
        "yt-dlp[default,curl-cffi]==2026.12.12",
        "yt-dlp[default,curl-cffi]==2026.12.14.235905.dev0",
    ]
    assert ytdlp.env()["PYTHONPATH"].split(os.pathsep)[0] == ytdlp.current_dir()


def test_ytdlp_keeps_the_copy_a_running_download_started_with(shared_ytdlp, tmp_path):
    latest, _ = shared_ytdlp
    folders = []
    for version in ("2026.01.01", "2026.02.02", "2026.03.03"):
        latest["stable"] = version
        ytdlp.install_ytdlp("stable")
        folders.append(ytdlp.current_dir())
    assert [os.path.isdir(f) for f in folders] == [False, True, True]
