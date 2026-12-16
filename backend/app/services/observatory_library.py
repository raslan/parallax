"""Observatory's libraries are the shared LibraryFolders. This finds one and looks a file up in
the shared file tables, which is the allow-list for everything Observatory serves.
"""

import os
import unicodedata

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.audio_file import AudioFile
from app.models.file import File
from app.models.image import ImageFile
from app.models.library_folder import LibraryFolder

_TABLES = (("video", File), ("image", ImageFile), ("audio", AudioFile))


class CatalogueError(Exception):
    status = 400
    code: str | None = None


class UnknownLibrary(CatalogueError):
    status = 404


class InvalidCover(CatalogueError):
    status = 400


def find_library(db: Session, library_id: int | None) -> LibraryFolder:
    """The live (not removed) library, or UnknownLibrary."""
    folder = db.get(LibraryFolder, library_id) if library_id else None
    if folder is None or folder.removed_at is not None:
        raise UnknownLibrary("Unknown folder")
    return folder


def find_file(db: Session, base: str, rel: str) -> tuple[str, str, int] | None:
    """(kind, the path as the disk spells it, its row id) of the catalogued file at `rel` under
    `base`.

    `rel` is the NFC key; a file named in NFD on disk is stored so, so both spellings are tried.
    """
    root = base.rstrip(os.sep)
    spellings = {f"{root}/{rel}", f"{root}/{unicodedata.normalize('NFD', rel)}"}
    for kind, model in _TABLES:
        row = db.execute(
            select(model.path, model.id).where(model.path.in_(spellings)).limit(1)
        ).first()
        if row is not None:
            return kind, row[0], row[1]
    return None


def audio_in_folder(db: Session, base: str, folder: str) -> list[tuple[str, float | None]]:
    """(rel path, duration) of the audio files directly in `folder` ("" = the library root)."""
    root = base.rstrip(os.sep)
    prefix = f"{root}/{folder}/" if folder else f"{root}/"
    rows = db.execute(
        select(AudioFile.path, AudioFile.duration).where(AudioFile.path.startswith(prefix))
    ).all()
    found = [
        (unicodedata.normalize("NFC", path[len(root) + 1 :]), duration)
        for path, duration in rows
        if "/" not in path[len(prefix) :]
    ]
    return sorted(found)


def audio_duration(db: Session, base: str, rel: str) -> float | None:
    found = find_file(db, base, rel)
    if found is None or found[0] != "audio":
        return None
    return db.scalar(select(AudioFile.duration).where(AudioFile.path == found[1]))
