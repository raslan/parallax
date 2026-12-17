"""Keeps the downloaded tools current: installs newer versions at start-up and on request, and
looks for them in between. Everything here may fail offline and must then stay quiet."""

import asyncio
import logging
import subprocess
import tarfile
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime

from app.database import SessionLocal
from app.models.settings import get_setting
from app.services import gallery_dl_install, node_runtime, ytdlp
from app.services.common import now
from app.services.subtitle_sync import ensure_alass

logger = logging.getLogger(__name__)

CHECK_SECONDS = 600
ERRORS = (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError, tarfile.TarError)


@dataclass(frozen=True)
class Tool:
    """Each callable takes the Downloads page's release channel; most tools ignore it."""

    installed: Callable[[str], str | None]
    latest: Callable[[str], str]
    install: Callable[[str], None]


# yt-dlp first: a gallery-dl that fails to install must not hold it back.
TOOLS = {
    "ytdlp": Tool(
        lambda _: ytdlp.installed_version(),
        ytdlp.latest_version,
        ytdlp.install_ytdlp,
    ),
    "gallery": Tool(
        lambda _: gallery_dl_install.installed_version(),
        lambda _: gallery_dl_install.latest_version(),
        lambda _: gallery_dl_install.install_gallerydl(),
    ),
    "node": Tool(
        lambda _: node_runtime.installed_version(),
        lambda _: node_runtime.latest_version(),
        lambda _: node_runtime.update_node(),
    ),
}


@dataclass(frozen=True)
class Status:
    id: str
    installed: str | None
    latest: str | None

    @property
    def update_available(self) -> bool:
        return self.latest is not None and self.latest != self.installed


_locks = {tool_id: threading.Lock() for tool_id in TOOLS}
_found: dict[str, tuple[str, str | None, str]] = {}  # id -> (channel, installed, latest)
_failing: set[str] = set()
_checked_at: datetime | None = None


def _channel() -> str:
    with SessionLocal() as db:
        return get_setting(db, "ytdlp_channel", "stable")


def _failed(tool_id: str, exc: Exception) -> None:
    """One warning when a tool starts failing, not one every check while offline."""
    level = logging.DEBUG if tool_id in _failing else logging.WARNING
    logger.log(level, "Could not check or update %s: %s", tool_id, exc)
    _failing.add(tool_id)


def _record(tool_id: str, channel: str, latest: str) -> None:
    if tool_id in _failing:
        logger.info("%s can be checked again", tool_id)
        _failing.discard(tool_id)
    _found[tool_id] = (channel, TOOLS[tool_id].installed(channel), latest)


def check() -> None:
    """Look for newer versions without installing anything. Blocking."""
    global _checked_at
    channel = _channel()
    for tool_id, tool in TOOLS.items():
        try:
            _record(tool_id, channel, tool.latest(channel))
        except ERRORS as exc:
            _failed(tool_id, exc)
    _checked_at = now()


def update(tool_id: str) -> bool:
    """Install the newest version unless it is already here; True when something changed.
    Raises when the check or the install fails. Blocking."""
    tool = TOOLS[tool_id]
    with _locks[tool_id]:
        channel = _channel()
        latest = tool.latest(channel)
        changed = tool.installed(channel) != latest
        if changed:
            tool.install(channel)
            logger.info("Updated %s to %s", tool_id, latest)
        _record(tool_id, channel, latest)
    return changed


def update_each(*tool_ids: str) -> bool:
    """Update the tools behind one button; True when any of them changed. Blocking."""
    changed = [update(tool_id) for tool_id in tool_ids]
    return any(changed)


def status() -> tuple[list[Status], datetime | None]:
    """What the last check found, without touching the network."""
    channel = _channel()
    result = []
    for tool_id in TOOLS:
        found_channel, installed, latest = _found.get(tool_id, (None, None, None))
        if found_channel != channel:
            installed, latest = None, None
        result.append(Status(tool_id, installed, latest))
    return result, _checked_at


def _start_up() -> None:
    try:
        ensure_alass()
    except ERRORS as exc:
        _failed("alass", exc)
    for tool_id in TOOLS:
        try:
            update(tool_id)
        except ERRORS as exc:
            _failed(tool_id, exc)


async def run() -> None:
    """The background task: update once, then only look."""
    await asyncio.to_thread(_start_up)
    while True:
        await asyncio.sleep(CHECK_SECONDS)
        await asyncio.to_thread(check)
