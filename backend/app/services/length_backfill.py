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

from sqlalchemy import select

from app.database import SessionLocal
from app.models.audio_file import AudioFile
from app.services import audio_scanner, media_length, observatory_data

logger = logging.getLogger(__name__)


def start() -> None:
    threading.Thread(target=correct_stored_lengths, daemon=True, name="length-backfill").start()


def correct_stored_lengths() -> None:
    try:
        _correct_libraries()
    except Exception:  # noqa: BLE001 - tried again at the next start
        logger.exception("could not check stored audio lengths")


def _true_length(path: str) -> dict | None:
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
            moved = media_length.length_moved(row.duration, meta["duration"])
            row.duration, row.length_checked = meta["duration"], True
            db.commit()
        if moved:
            observatory_data.drop_peaks(path)
