"""Galleries' own copy of gallery-dl and yt-dlp: what is installed and newest, and installing it."""

import os
import re
import shutil
import subprocess
import sys

import requests

from app.config import GALLERY_DL_DIR
from app.services.download_common import latest_release_tag

GALLERY_DL_PKG_DIR = os.path.join(GALLERY_DL_DIR, "site")
# gallery-dl's `ytdl:` backend imports yt-dlp as a Python module (the standalone binary the
# Downloads page uses can't be imported), so it rides along in the same --target dir. The
# `.dev0` bound makes pip prefer yt-dlp's nightly builds without a global --pre, which would
# also admit pre-release *dependencies*. `curl-cffi` is its own extra (not part of `default`):
# without it `--impersonate` has no targets and the module can't fetch from sites that
# fingerprint TLS.
YTDLP_NIGHTLY_SPEC = "yt-dlp[default,curl-cffi]>=2026.1.1.dev0"
_NIGHTLY_RELEASES = "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest"
_HEAD_COMMIT = "https://codeberg.org/api/v1/repos/mikf/gallery-dl/branches/master"
# The commit a build came from: its version number does not change between commits.
_COMMIT_FILE = ".parallax-commit"


def gallery_dl_spec(commit: str) -> str:
    return f"gallery-dl @ https://codeberg.org/mikf/gallery-dl/archive/{commit}.tar.gz"


def _read(*parts: str) -> str | None:
    try:
        with open(os.path.join(GALLERY_DL_PKG_DIR, *parts), encoding="utf-8") as f:
            return f.read()
    except OSError:
        return None


def installed_version() -> str | None:
    """`<gallery-dl commit> / <yt-dlp version>`, or None when this install is not complete."""
    commit = _read(_COMMIT_FILE)
    ytdlp = re.search(r"__version__ = '([^']+)'", _read("yt_dlp", "version.py") or "")
    return f"{commit[:10]} / {ytdlp[1]}" if commit and ytdlp else None


def _head_commit() -> str:
    response = requests.get(_HEAD_COMMIT, timeout=20)
    response.raise_for_status()
    return str(response.json()["commit"]["id"])


def latest_version() -> str:
    return f"{_head_commit()[:10]} / {latest_release_tag(_NIGHTLY_RELEASES)}"


def install_gallerydl(commit: str | None = None) -> None:
    """pip-install the gallery-dl and yt-dlp nightlies into GALLERY_DL_PKG_DIR, atomically.
    Blocking — callers wrap in asyncio.to_thread."""
    commit = commit or _head_commit()
    os.makedirs(GALLERY_DL_DIR, exist_ok=True)
    staging = GALLERY_DL_PKG_DIR + ".new"
    if os.path.isdir(staging):
        shutil.rmtree(staging, ignore_errors=True)
    try:
        subprocess.run(
            [
                sys.executable,
                "-m",
                "pip",
                "install",
                "--target",
                staging,
                "--upgrade",
                gallery_dl_spec(commit),
                YTDLP_NIGHTLY_SPEC,
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=600,
        )
        with open(os.path.join(staging, _COMMIT_FILE), "w", encoding="utf-8") as f:
            f.write(commit)
        backup = GALLERY_DL_PKG_DIR + ".old"
        if os.path.isdir(backup):
            shutil.rmtree(backup, ignore_errors=True)
        if os.path.isdir(GALLERY_DL_PKG_DIR):
            os.replace(GALLERY_DL_PKG_DIR, backup)
        os.replace(staging, GALLERY_DL_PKG_DIR)
        if os.path.isdir(backup):
            shutil.rmtree(backup, ignore_errors=True)
    except subprocess.CalledProcessError as e:
        tail = (e.stderr or e.stdout or "").strip()[-800:]
        raise RuntimeError(f"pip install failed (exit {e.returncode}): {tail}") from e
    finally:
        shutil.rmtree(staging, ignore_errors=True)
