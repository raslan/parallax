"""What the watcher and the scans ask about an unfinished folder change.

Kept apart from `folder_ops`, which imports both of them.
"""

import json
import os
from collections.abc import Sequence

from sqlalchemy.orm import Session

from app.models.job import Job, JobStatus, JobType
from app.models.library_folder import LibraryFolder
from app.models.settings import Setting

JOURNAL_KEY = "folder_op_pending"

UNFINISHED = "A folder change here is unfinished. Reconnect its drive and restart Parallax."
MERGING = "A folder merge is working here. Scan again when it is done."


def _key(path: str) -> str:
    return os.path.realpath(path).rstrip(os.sep) + os.sep


def job_settings(text: str | None) -> dict:
    try:
        data = json.loads(text or "")
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def folder_job_paths(db: Session, folder_id: int | None, rels: Sequence[str | None]) -> list[str]:
    """`rels` of a library folder as paths; none when the folder is gone."""
    folder = db.query(LibraryFolder).filter(LibraryFolder.id == folder_id).first()
    return [os.path.join(folder.path, rel or "") for rel in rels] if folder else []


def merge_paths(db: Session, data: dict) -> list[str]:
    ends = [data.get("source"), data.get("dest")]
    return folder_job_paths(db, data.get("folder_id"), ends)


def _merging(db: Session, library_path: str) -> bool:
    """Whether a queued or running merge has files here: a scan would prune the moved rows."""
    active = Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING])
    rows = db.query(Job.settings).filter(Job.type == JobType.FOLDER_MERGE, active)
    return any(_meet(merge_paths(db, job_settings(text)), [library_path]) for (text,) in rows)


def changing(db: Session, library_path: str) -> bool:
    """Whether a folder rename or merge that touches `library_path` is pending or running."""
    return touches(db, [library_path]) or _merging(db, library_path)


def scan_refusal(db: Session, library_path: str) -> Exception | None:
    """Why a scan of `library_path` must not run, or None."""
    if blocks(db, library_path):
        return RuntimeError(UNFINISHED)
    if _merging(db, library_path):
        return RuntimeError(MERGING)
    if not os.path.isdir(library_path):
        return FileNotFoundError(f"Library folder not found: {library_path}")
    return None


def _read(db: Session) -> tuple[list[str], bool]:
    """The paths the journal moves, and whether the main database is committed."""
    setting = db.get(Setting, JOURNAL_KEY, populate_existing=True)
    if setting is None:
        return [], False
    try:
        data = json.loads(setting.value)
        maps = (data.get(name, {}) for name in ("dirs", "files", "folders"))
        paths = [path for moves in maps for pair in moves.items() for path in pair]
        return paths, "committed" in data
    except (ValueError, TypeError, AttributeError):
        return [], False  # unreadable: `recover` drops it


def _meet(paths: list[str], others: list[str]) -> bool:
    keys = [_key(p) for p in paths]
    return any(a.startswith(b) or b.startswith(a) for a in map(_key, others) for b in keys)


def touches(db: Session, paths: list[str]) -> bool:
    """Whether the journal moves anything at, above or below `paths`."""
    return _meet(_read(db)[0], paths)


def blocks(db: Session, library_path: str) -> bool:
    """Whether records under `library_path` still wait to follow a folder that moved on disk.
    Once the main database is committed they match the disk again, so nothing is held."""
    paths, committed = _read(db)
    return not committed and _meet(paths, [library_path])
