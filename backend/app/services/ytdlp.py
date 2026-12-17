"""The one copy of yt-dlp that Downloads runs and Galleries imports: installing it, running it."""

import os
import re
import shutil
import subprocess
import sys

from app.config import DATA_DIR
from app.services import node_runtime
from app.services.download_common import (
    latest_release_tag,
    parse_impersonate_targets,
    pip_install_dir,
    probe_version,
)

# One folder per version: a running download keeps importing from the one it started with.
_ROOT = os.path.join(DATA_DIR, "ytdlp-site")
_CURRENT = "current"
_RELEASES = {
    "stable": "https://github.com/yt-dlp/yt-dlp/releases/latest",
    "nightly": "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest",
}


def requirement(channel: str, version: str) -> str:
    """The pip requirement for one release. PyPI names a nightly `<tag>.dev0`; `curl-cffi` is its
    own extra, and without it `--impersonate` has no targets."""
    suffix = ".dev0" if channel == "nightly" else ""
    return f"yt-dlp[default,curl-cffi]=={version}{suffix}"


def current_dir() -> str | None:
    """The installed copy's folder, or None while only the image's own yt-dlp is there."""
    try:
        with open(os.path.join(_ROOT, _CURRENT), encoding="utf-8") as f:
            path = os.path.join(_ROOT, f.read().strip())
    except OSError:
        return None
    return path if os.path.isdir(os.path.join(path, "yt_dlp")) else None


def argv() -> list[str]:
    return [sys.executable, "-m", "yt_dlp", *node_runtime.js_runtime_args()]


def env() -> dict[str, str]:
    """os.environ with the installed copy ahead of the image's on PYTHONPATH."""
    result = os.environ.copy()
    if path := current_dir():
        existing = result.get("PYTHONPATH", "")
        result["PYTHONPATH"] = path + (os.pathsep + existing if existing else "")
    # The container user has no home, so the solved YouTube challenges need a place to persist.
    result["XDG_CACHE_HOME"] = os.path.join(_ROOT, "cache")
    return result


def run(args: list[str], timeout: int) -> subprocess.CompletedProcess[str]:
    """Run the shared copy to completion and capture what it prints. Blocking."""
    return subprocess.run(
        [*argv(), *args], capture_output=True, text=True, timeout=timeout, env=env(), check=False
    )


def installed_version() -> str | None:
    if not (path := current_dir()):
        return None
    try:
        with open(os.path.join(path, "yt_dlp", "version.py"), encoding="utf-8") as f:
            found = re.search(r"__version__ = '([^']+)'", f.read())
    except OSError:
        return None
    return found[1] if found else None


def latest_version(channel: str) -> str:
    return latest_release_tag(_RELEASES.get(channel, _RELEASES["stable"]))


def _prune(keep: set[str]) -> None:
    for name in os.listdir(_ROOT):
        path = os.path.join(_ROOT, name)
        if name not in keep | {_CURRENT, "cache"} and os.path.isdir(path):
            shutil.rmtree(path, ignore_errors=True)


def install_ytdlp(channel: str = "stable") -> None:
    """Install the newest release of the channel and point at it. Blocking."""
    version = latest_version(channel)
    previous = os.path.basename(current_dir() or "")
    os.makedirs(_ROOT, exist_ok=True)
    pip_install_dir(os.path.join(_ROOT, version), [requirement(channel, version)])
    pointer = os.path.join(_ROOT, _CURRENT)
    with open(pointer + ".tmp", "w", encoding="utf-8") as f:
        f.write(version)
    os.replace(pointer + ".tmp", pointer)
    _prune({version, previous})


def get_ytdlp_info() -> dict:
    version = installed_version()
    if version:
        return {"installed": True, "version": version, "path": current_dir()}
    fallback = probe_version(sys.executable, ("-m", "yt_dlp", "--version"))
    return {"installed": fallback is not None, "version": fallback, "path": "built into the image"}


def list_impersonate_targets() -> list[str]:
    """Return available impersonate target names. Blocking."""
    try:
        result = run(["--list-impersonate-targets"], 30)
    except (OSError, subprocess.SubprocessError):
        return []
    return parse_impersonate_targets(result.stdout)
