import logging
import os

import pytest

from app.services import gallery_dl_install, tool_updates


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
        package = os.path.join(cmd[cmd.index("--target") + 1], "yt_dlp")
        os.makedirs(package)
        with open(os.path.join(package, "version.py"), "w") as f:
            f.write("__version__ = '2026.12.14.235905'\n")

    monkeypatch.setattr(gallery_dl_install, "GALLERY_DL_DIR", str(tmp_path))
    monkeypatch.setattr(gallery_dl_install, "GALLERY_DL_PKG_DIR", str(tmp_path / "site"))
    monkeypatch.setattr(gallery_dl_install.subprocess, "run", fake_run)
    assert gallery_dl_install.installed_version() is None

    gallery_dl_install.install_gallerydl("abcdef0123456789")

    assert gallery_dl_install.gallery_dl_spec("abcdef0123456789") in seen["cmd"]
    assert gallery_dl_install.YTDLP_NIGHTLY_SPEC in seen["cmd"]
    assert gallery_dl_install.YTDLP_NIGHTLY_SPEC.endswith(".dev0")
    assert "--pre" not in seen["cmd"]
    assert gallery_dl_install.installed_version() == "abcdef0123 / 2026.12.14.235905"
    assert sorted(p.name for p in tmp_path.iterdir()) == ["site"]
