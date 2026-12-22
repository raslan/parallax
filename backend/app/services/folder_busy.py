"""Whether a job, download or show is working at, above or below a folder."""

import json
import os
from collections.abc import Sequence

from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from app.models.audio_library import AudioLibrary
from app.models.download import Download, DownloadStatus
from app.models.gallery_download import GalleryDownload, GalleryDownloadStatus
from app.models.image_library import ImageLibrary
from app.models.job import (
    AUDIO_LIBRARY_JOB_TYPES,
    IMAGE_LIBRARY_JOB_TYPES,
    Job,
    JobType,
    video_library_job_filter,
)
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.show import Show
from app.services import show_health, show_sync
from app.services.library_folders import Kind, folder_key

LIBRARIES: tuple[
    tuple[Kind, type[Library] | type[ImageLibrary] | type[AudioLibrary], ColumnElement[bool]], ...
] = (
    ("video", Library, video_library_job_filter()),
    ("image", ImageLibrary, Job.type.in_(IMAGE_LIBRARY_JOB_TYPES)),
    ("audio", AudioLibrary, Job.type.in_(AUDIO_LIBRARY_JOB_TYPES)),
)


def overlaps(path: str, keys: Sequence[str]) -> bool:
    key = folder_key(path)
    return any(key.startswith(k) or k.startswith(key) for k in keys)


def job_settings(text: str | None) -> dict:
    try:
        data = json.loads(text or "")
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _folder_job_paths(db: Session, folder_id: int | None, rels: Sequence[str | None]) -> list[str]:
    folder = db.query(LibraryFolder).filter(LibraryFolder.id == folder_id).first()
    return [os.path.join(folder.path, rel or "") for rel in rels] if folder else []


def _job_paths(db: Session, job_type: str, data: dict) -> list[str]:
    """The paths a job's settings name, for the jobs that belong to no library."""
    if job_type == JobType.OBSERVATORY_PEAKS:
        # Its `library_id` is a library folder's, and its `folder` is relative to that.
        return _folder_job_paths(db, data.get("library_id"), [data.get("folder")])
    if job_type == JobType.FOLDER_MERGE:
        ends = [data.get("source"), data.get("dest")]
        return _folder_job_paths(db, data.get("folder_id"), ends)
    results = data.get("results") or []
    rows = [
        *(data.get("items") or []),
        *(results.values() if isinstance(results, dict) else results),
    ]
    paths = [data.get("path"), *(data.get("video_paths") or [])]
    paths += [row.get("video_path") for row in rows if isinstance(row, dict)]
    return [p for p in paths if isinstance(p, str) and p]


def _job_on(db: Session, keys: Sequence[str], jobs: ColumnElement[bool]) -> bool:
    for job_type, library_id, text in db.query(Job.type, Job.library_id, Job.settings).filter(jobs):
        data = job_settings(text)
        # A selection can span libraries. Only a folder inside counts: its parent is not in use.
        if any(folder_key(f).startswith(k) for f in data.get("folders", ()) for k in keys):
            return True
        if library_id is None and any(overlaps(p, keys) for p in _job_paths(db, job_type, data)):
            return True
    return False


def is_busy(db: Session, paths: Sequence[str], jobs: ColumnElement[bool]) -> bool:
    """`jobs` says which jobs count as working."""
    keys = [folder_key(p) for p in paths]
    if _job_on(db, keys, jobs):
        return True
    for _, model, job_types in LIBRARIES:
        ids = [i for i, p in db.query(model.id, model.path) if overlaps(p, keys)]
        if db.query(Job.id).filter(Job.library_id.in_(ids), jobs, job_types).first():
            return True
    for model, status in ((Download, DownloadStatus), (GalleryDownload, GalleryDownloadStatus)):
        rows = db.query(model.output_dir).filter(model.status.in_([status.PENDING, status.RUNNING]))
        if any(overlaps(d, keys) for (d,) in rows):
            return True
    for show_id, folder in db.query(Show.id, Show.folder):
        working = show_sync.sync_active(show_id) or show_health.locked(show_id)
        if working and overlaps(folder, keys):
            return True
    return False
