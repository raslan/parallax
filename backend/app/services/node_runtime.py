"""Node, the JavaScript runtime the downloaders need for YouTube. Fetched into the data volume."""

import hashlib
import logging
import os
import platform
import shutil
import tarfile
import threading
import urllib.request

from app.config import DATA_DIR
from app.services.download_common import probe_version

logger = logging.getLogger(__name__)

NODE_BIN = os.path.join(DATA_DIR, "node")
# The current LTS line. Moving to the next one is a deliberate change here.
_RELEASES = "https://nodejs.org/dist/latest-v26.x/"
_ARCH = {"x86_64": "x64", "amd64": "x64", "aarch64": "arm64", "arm64": "arm64"}
# First yt-dlp release that knows --js-runtimes; an older one exits on the unknown option.
_FIRST_WITH_JS_RUNTIMES = "2025.11"
_INSTALL_ERRORS = (OSError, RuntimeError, tarfile.TarError)

_lock = threading.Lock()


def js_runtime_args(ytdlp_version: str | None = None) -> list[str]:
    """yt-dlp options naming Node, or none for a release too old to take them."""
    if ytdlp_version and ytdlp_version < _FIRST_WITH_JS_RUNTIMES:
        return []
    return ["--js-runtimes", f"node:{NODE_BIN}"]


def latest_release(shasums: str, machine: str) -> tuple[str, str, str]:
    """(version, archive name, sha256) of this CPU's Linux build in a SHASUMS256.txt."""
    arch = _ARCH.get(machine.lower())
    suffix = f"-linux-{arch}.tar.xz"
    for line in shasums.splitlines():
        digest, _, name = line.strip().partition("  ")
        if arch and name.startswith("node-v") and name.endswith(suffix):
            return name[len("node-") : -len(suffix)], name, digest
    raise RuntimeError(f"no Node build for {machine}")


def _open(name: str):
    return urllib.request.urlopen(_RELEASES + name, timeout=60)  # noqa: S310 - fixed nodejs.org URL


def _install(name: str, digest: str) -> None:
    archive, tmp = NODE_BIN + ".tar.xz.tmp", NODE_BIN + ".tmp"
    try:
        with _open(name) as response, open(archive, "wb") as out:
            shutil.copyfileobj(response, out)
        with open(archive, "rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                raise RuntimeError(f"checksum mismatch for {name}")
        member = f"{name.removesuffix('.tar.xz')}/bin/node"
        with tarfile.open(archive) as tar:
            source = tar.extractfile(member)
            if source is None:
                raise RuntimeError(f"{name} has no {member}")
            with source, open(tmp, "wb") as out:
                shutil.copyfileobj(source, out)
        os.chmod(tmp, 0o755)  # noqa: S103 - a downloaded program has to be runnable
        os.replace(tmp, NODE_BIN)
    finally:
        for leftover in (archive, tmp):
            if os.path.exists(leftover):
                os.remove(leftover)


def installed_version() -> str | None:
    return probe_version(NODE_BIN)


def _newest() -> tuple[str, str, str]:
    with _open("SHASUMS256.txt") as response:
        shasums = response.read().decode()
    return latest_release(shasums, platform.machine())


def latest_version() -> str:
    return _newest()[0]


def update_node() -> None:
    """Install the newest release of the line unless it is already here. Blocking."""
    with _lock:
        version, name, digest = _newest()
        if installed_version() == version:
            return
        _install(name, digest)
        logger.info("Installed Node %s", version)


def ensure_node() -> None:
    """Install Node only if there is none, so a run never waits on a version check. Blocking."""
    if not os.access(NODE_BIN, os.X_OK):
        update_node()


def try_install(install=None) -> str | None:
    """Run an install step, returning why it failed instead of raising."""
    try:
        (install or ensure_node)()
    except _INSTALL_ERRORS as exc:
        logger.warning("Could not fetch Node: %s", exc)
        return str(exc)
    return None
