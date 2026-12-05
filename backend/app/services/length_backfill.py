"""Puts right the lengths stored before they were checked.

An MP3 with no Xing header and a raw AAC stream state no length, and what ffprobe guesses from the
bitrate can be off by a factor. Rows of those formats that were never checked are probed once, in
the background after start-up, so an unchanged library needs no rescan. A file that cannot be
reached is left for the next start; a changed one is left to the scan that will read it anyway.
Waveforms drawn against a wrong length are deleted, to be drawn again.
"""

import logging
import os
import threading

from sqlalchemy import delete, select

from app.database import SessionLocal
from app.models.audio_file import AudioFile
from app.models.observatory import ObsEntry, ObsPeaks
from app.observatory_db import ObsSession
from app.services import audio_scanner, media_length
from app.services import observatory_files as files
from app.services.sandbox_common import SandboxError

logger = logging.getLogger(__name__)


def start() -> None:
    threading.Thread(target=correct_stored_lengths, daemon=True, name="length-backfill").start()


def correct_stored_lengths(*, parallax: bool = True, observatory: bool = True) -> None:
    for wanted, run in ((parallax, _correct_libraries), (observatory, _correct_observatory)):
        if wanted:
            try:
                run()
            except Exception:  # noqa: BLE001 - tried again at the next start
                logger.exception("could not check stored audio lengths")


def _true_length(path: str) -> dict | None:
    """The probe of `path`, or None when its length could not be established."""
    meta = audio_scanner.probe_audio_metadata_guarded(path)
    return meta if meta["probe_ok"] and meta["length_checked"] else None


def _correct_libraries() -> None:
    with SessionLocal() as db:
        rows = db.execute(
            select(AudioFile.id, AudioFile.path, AudioFile.size, AudioFile.file_mtime).where(
                AudioFile.length_checked.is_not(True),
                AudioFile.extension.in_(audio_scanner.GUESSABLE_EXTENSIONS),
            )
        ).all()
    for file_id, path, size, mtime in rows:
        try:
            st = os.stat(path)
        except OSError:
            continue
        if st.st_size != size or (mtime is not None and st.st_mtime != mtime):
            continue
        meta = _true_length(path)
        if meta is None:
            continue
        with SessionLocal() as db:
            row = db.get(AudioFile, file_id)
            if row is None or row.size != size or row.file_mtime != mtime:
                continue
            row.duration, row.length_checked = meta["duration"], True
            db.commit()


def _correct_observatory() -> None:
    with ObsSession() as obs:
        rows = obs.execute(
            select(ObsEntry.root_id, ObsEntry.rel_path, ObsEntry.size, ObsEntry.mtime).where(
                ObsEntry.kind == "audio",
                ObsEntry.length_checked.is_not(True),
                ObsEntry.missing.is_(False),
            )
        ).all()
    for root_id, rel, size, mtime in rows:
        if os.path.splitext(rel)[1].lower() not in audio_scanner.GUESSABLE_EXTENSIONS:
            continue
        try:
            with ObsSession() as obs:
                served = files.resolve(obs, root_id, rel)
            unchanged = served.size == size and os.stat(served.real).st_mtime == mtime
        except (files.CatalogueError, SandboxError, ValueError, OSError):
            continue
        meta = _true_length(served.real) if unchanged else None
        if meta is None:
            continue
        with ObsSession() as obs:
            entry = obs.get(ObsEntry, (root_id, rel))
            if entry is None or (entry.size, entry.mtime) != (size, mtime):
                continue
            if media_length.length_moved(entry.duration, meta["duration"]):
                obs.execute(
                    delete(ObsPeaks).where(ObsPeaks.root_id == root_id, ObsPeaks.rel_path == rel)
                )
            entry.duration, entry.length_checked = meta["duration"], True
            obs.commit()
