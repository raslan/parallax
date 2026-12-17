"""Galleries' copy of gallery-dl: what is installed and newest, and installing it."""

import os

import requests

from app.config import GALLERY_DL_DIR
from app.services.download_common import pip_install_dir

GALLERY_DL_PKG_DIR = os.path.join(GALLERY_DL_DIR, "site")
_HEAD_COMMIT = "https://codeberg.org/api/v1/repos/mikf/gallery-dl/branches/master"
# The commit a build came from: its version number does not change between commits.
_COMMIT_FILE = ".parallax-commit"


def gallery_dl_spec(commit: str) -> str:
    return f"gallery-dl @ https://codeberg.org/mikf/gallery-dl/archive/{commit}.tar.gz"


def installed_version() -> str | None:
    """The installed commit, or None when there is no complete install."""
    try:
        with open(os.path.join(GALLERY_DL_PKG_DIR, _COMMIT_FILE), encoding="utf-8") as f:
            return f.read()[:10] or None
    except OSError:
        return None


def _head_commit() -> str:
    response = requests.get(_HEAD_COMMIT, timeout=20)
    response.raise_for_status()
    return str(response.json()["commit"]["id"])


def latest_version() -> str:
    return _head_commit()[:10]


def install_gallerydl(commit: str | None = None) -> None:
    """pip-install the newest gallery-dl into GALLERY_DL_PKG_DIR, atomically. Blocking."""
    commit = commit or _head_commit()
    os.makedirs(GALLERY_DL_DIR, exist_ok=True)
    pip_install_dir(GALLERY_DL_PKG_DIR, [gallery_dl_spec(commit)], (_COMMIT_FILE, commit))
