"""The yt-dlp program the Downloads page runs: where it is, installing it and what it accepts."""

import os
import subprocess
from functools import lru_cache

from app.config import DATA_DIR
from app.services import node_runtime
from app.services.download_common import (
    install_binary,
    latest_release_tag,
    parse_impersonate_targets,
    probe_version,
    resolve_binary,
)

_YTDLP_BIN = os.path.join(DATA_DIR, "yt-dlp")  # stored in data volume, writable by container user
_YTDLP_URLS = {
    "stable": "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux",
    "nightly": "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/yt-dlp_linux",
}


def ytdlp_bin() -> str | None:
    """Return path to yt-dlp binary: data-volume location first, then PATH fallback."""
    return resolve_binary(_YTDLP_BIN, "yt-dlp")


@lru_cache(maxsize=1)
def _version_at(path: str, _mtime: float) -> str | None:
    return probe_version(path)


def js_args() -> list[str]:
    """Name Node to yt-dlp, unless the installed binary is too old to take the option."""
    path = ytdlp_bin()
    if not path or not os.path.isfile(path):
        return node_runtime.js_runtime_args()
    return node_runtime.js_runtime_args(_version_at(path, os.path.getmtime(path)))


def get_ytdlp_info() -> dict:
    path = ytdlp_bin()
    if path is None:
        return {"installed": False, "version": None, "path": None}
    return {"installed": True, "version": probe_version(path), "path": path}


def downloaded_version() -> str | None:
    """The version of the copy in the data volume; the image's fallback does not count."""
    return probe_version(_YTDLP_BIN) if os.path.isfile(_YTDLP_BIN) else None


def latest_version(channel: str) -> str:
    url = _YTDLP_URLS.get(channel, _YTDLP_URLS["stable"])
    return latest_release_tag(url.partition("/download/")[0])


def install_ytdlp(channel: str = "stable") -> None:
    """Download latest yt-dlp standalone binary from GitHub releases.

    The binary bundles all dependencies including curl-cffi.
    Blocking — callers must wrap in asyncio.to_thread if called from async context.
    """
    url = _YTDLP_URLS.get(channel, _YTDLP_URLS["stable"])
    install_binary(url, _YTDLP_BIN)


def list_impersonate_targets() -> list[str]:
    """Return available impersonate target names from the installed yt-dlp binary.

    Blocking — callers must wrap in asyncio.to_thread if called from async context.
    """
    bin_path = ytdlp_bin()
    if not bin_path:
        return []
    try:
        result = subprocess.run(
            [bin_path, "--list-impersonate-targets"],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return []
    return parse_impersonate_targets(result.stdout)
