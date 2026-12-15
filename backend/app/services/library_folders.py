import os
from typing import Literal

from sqlalchemy.orm import Session

from app.models.audio_library import AudioLibrary
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.services import observatory_data
from app.services.common import is_ignored_dir, is_ignored_media_name, library_overlap, now
from app.services.sandbox_common import kind_of

Kind = Literal["video", "image", "audio"]

_MODELS: dict[str, type[Library] | type[ImageLibrary] | type[AudioLibrary]] = {
    "video": Library,
    "image": ImageLibrary,
    "audio": AudioLibrary,
}
KINDS: tuple[Kind, ...] = ("video", "image", "audio")
_KIND_LABEL = {"video": "Video", "image": "Image", "audio": "Audio"}


class FolderConflict(Exception):
    """The folder cannot be added: a library of a ticked kind already covers part of it."""


class FolderInvalid(Exception):
    """The request names a path that does not fit."""


def folder_key(path: str) -> str:
    return os.path.realpath(path).rstrip(os.sep) + os.sep


def _find_or_create(db: Session, path: str, name: str) -> LibraryFolder:
    same_text = db.query(LibraryFolder).filter(LibraryFolder.path == path).first()
    if same_text:
        return same_text
    key = folder_key(path)
    for folder in db.query(LibraryFolder).all():
        if folder_key(folder.path) == key:
            return folder
    folder = LibraryFolder(name=name, path=path)
    db.add(folder)
    db.flush()
    return folder


def attach_folder(db: Session, lib: Library | ImageLibrary | AudioLibrary) -> None:
    """Point a newly added library at the folder row it shares with its siblings."""
    lib.folder_id = _find_or_create(db, lib.path, lib.name).id


def backfill_library_folders(db: Session) -> None:
    """Give every library without a folder row one, grouping libraries that share a path.

    A folder left with no library is a removed one, waiting for Restore.
    """
    for model in _MODELS.values():
        for lib in db.query(model).filter(model.folder_id.is_(None)).order_by(model.id):
            attach_folder(db, lib)
    db.flush()
    for folder in db.query(LibraryFolder):
        has_libraries = bool(folder_libraries(db, folder))
        if folder.removed_at is None and not has_libraries:
            folder.removed_at = now()
            folder.removed_kinds = ""
        elif folder.removed_at is not None and has_libraries:
            folder.removed_at = None
            folder.removed_kinds = None
    db.commit()


def folder_libraries(db: Session, folder: LibraryFolder) -> list[dict]:
    return [
        {"kind": kind, "id": lib.id}
        for kind, model in _MODELS.items()
        for lib in db.query(model).filter(model.folder_id == folder.id).order_by(model.id)
    ]


def count_media(path: str) -> dict[str, int]:
    """How many video, image and audio files a library over `path` would index.

    Skips what the scanners skip (`_originals`, temp and hidden files, and for images any
    `_` folder).
    """
    if not os.path.isdir(path):
        raise FolderInvalid("Path does not exist or is not a directory")
    counts = {"video": 0, "image": 0, "audio": 0}
    for root, dirs, files in os.walk(path):
        dirs[:] = [d for d in dirs if not is_ignored_dir(d)]
        rel = os.path.relpath(root, path).split(os.sep)
        in_image_scope = not any(part.startswith("_") for part in rel)
        for name in files:
            kind = kind_of(name)
            if kind == "image" and not in_image_scope:
                continue
            if kind in counts and not is_ignored_media_name(name):
                counts[kind] += 1
    return counts


def add_folder(
    db: Session, path: str, kinds: list[Kind], name: str = ""
) -> tuple[LibraryFolder, list[tuple[Kind, int, str]]]:
    """Create one library per ticked kind over `path`; returns the folder and the new libraries."""
    if not os.path.isdir(path):
        raise FolderInvalid("Path does not exist or is not a directory")
    kinds = list(dict.fromkeys(kinds))
    for kind in kinds:
        model = _MODELS[kind]
        clash = library_overlap([p for (p,) in db.query(model.path)], path)
        if clash:
            existing = db.query(model).filter(model.path == clash).first()
            raise FolderConflict(
                f"This folder overlaps the {_KIND_LABEL[kind]} library "
                f"“{existing.name if existing else clash}” at {clash}. "
                "Browse it from that library instead."
            )
    name = name or os.path.basename(path.rstrip(os.sep)) or path
    folder = _find_or_create(db, path, name)
    folder.removed_at = None
    folder.removed_kinds = None
    created: list[tuple[Kind, int, str]] = []
    for kind in kinds:
        lib = _MODELS[kind](name=name, path=path, folder_id=folder.id)
        db.add(lib)
        db.flush()
        created.append((kind, lib.id, lib.path))
    db.commit()
    return folder, created


def update_folder(db: Session, folder: LibraryFolder, fields: dict) -> LibraryFolder:
    root = folder_key(folder.path)
    for field in ("obs_media_start", "obs_audio_start"):
        value = fields.get(field)
        if value and not (folder_key(value).startswith(root) and os.path.isdir(value)):
            raise FolderInvalid("The base folder must be an existing folder inside this one")
    if "name" in fields:
        fields["name"] = (fields["name"] or "").strip()
        if not fields["name"]:
            raise FolderInvalid("The name cannot be empty")
    for field in ("obs_media_start", "obs_audio_start"):
        if field in fields:
            fields[field] = fields[field] or None
    for field, value in fields.items():
        setattr(folder, field, value)
    db.commit()
    return folder


def active_folders(db: Session) -> list[LibraryFolder]:
    return (
        db.query(LibraryFolder)
        .filter(LibraryFolder.removed_at.is_(None))
        .order_by(LibraryFolder.created_at, LibraryFolder.id)
        .all()
    )


def removed_folders(db: Session) -> list[LibraryFolder]:
    return (
        db.query(LibraryFolder)
        .filter(LibraryFolder.removed_at.is_not(None))
        .order_by(LibraryFolder.removed_at.desc(), LibraryFolder.id)
        .all()
    )


def mark_removed(db: Session, folder: LibraryFolder, kinds: list[str]) -> None:
    """Keep a folder whose libraries were just deleted, for Restore or adding it again."""
    folder.removed_at = now()
    folder.removed_kinds = ",".join(kinds)
    db.commit()
    observatory_data.drop_derived(folder.id)


def forget_folder(db: Session, folder: LibraryFolder) -> None:
    observatory_data.forget(folder.id)
    observatory_data.drop_derived(folder.id)
    db.delete(folder)
    db.commit()
