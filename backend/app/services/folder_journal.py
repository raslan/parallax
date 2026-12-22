"""What the watcher and the scans ask about an unfinished folder change.

Kept apart from `folder_ops`, which imports both of them.
"""

import json
import os

from sqlalchemy.orm import Session

from app.models.settings import Setting

JOURNAL_KEY = "folder_op_pending"

UNFINISHED = "A folder change here is unfinished. Reconnect its drive and restart Parallax."


def _key(path: str) -> str:
    return os.path.realpath(path).rstrip(os.sep) + os.sep


def scan_refusal(db: Session, library_path: str) -> Exception | None:
    """Why a scan of `library_path` must not run, or None."""
    if blocks(db, library_path):
        return RuntimeError(UNFINISHED)
    if not os.path.isdir(library_path):
        return FileNotFoundError(f"Library folder not found: {library_path}")
    return None


def blocks(db: Session, library_path: str) -> bool:
    """Whether records under `library_path` still wait to follow a folder that moved on disk.
    Once the main database is committed they match the disk again, so nothing is held."""
    setting = db.get(Setting, JOURNAL_KEY, populate_existing=True)
    if setting is None:
        return False
    try:
        data = json.loads(setting.value)
        if "committed" in data:
            return False
        maps = (data.get(name, {}) for name in ("dirs", "files", "folders"))
        paths = [path for moves in maps for pair in moves.items() for path in pair]
    except (ValueError, TypeError, AttributeError):
        return False  # unreadable: `recover` drops it
    library = _key(library_path)
    keys = map(_key, paths)
    return any(library.startswith(key) or key.startswith(library) for key in keys)
