"""Rewrite every stored path after a folder or file moved on disk. Records keep their ids."""

import json
import os
import unicodedata
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from functools import cached_property

from sqlalchemy.orm import Session

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.file import File
from app.models.image import ImageFile
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.original import Backup
from app.models.settings import Setting
from app.models.show import Show, ShowVideo
from app.services import originals, thumbs
from app.services.gallery_options import LIST_DIRS_KEY, OPTIONS_KEY
from app.services.image_scanner import forget_image_row
from app.services.show_options import BASE_DIR_KEY


def _segments(path: str) -> tuple[str, ...]:
    return tuple(unicodedata.normalize("NFC", path).rstrip("/").split("/"))


@dataclass(frozen=True)
class PathMap:
    dirs: Mapping[str, str] = field(default_factory=dict)  # old abs dir -> new: moves the subtree
    files: Mapping[str, str] = field(default_factory=dict)  # old abs file -> new: wins over dirs

    @cached_property
    def _dirs(self) -> dict[tuple[str, ...], str]:
        return {_segments(old): new for old, new in self.dirs.items()}

    @cached_property
    def _files(self) -> dict[tuple[str, ...], str]:
        return {_segments(old): new for old, new in self.files.items()}

    def apply(self, path: str) -> str | None:
        """Where `path` is now, or None when unaffected. Below a moved folder, `path` keeps its
        own spelling."""
        wanted = _segments(path)
        if exact := self._files.get(wanted):
            return exact
        for depth in range(len(wanted), 0, -1):
            if new := self._dirs.get(wanted[:depth]):
                tail = path.split("/")[depth:]
                return "/".join([new.rstrip("/"), *tail]) if tail else new
        return None

    def inverted(self) -> "PathMap":
        return PathMap(
            dirs={new: old for old, new in self.dirs.items()},
            files={new: old for old, new in self.files.items()},
        )


def _forget_file(db: Session, row: File) -> None:
    thumbs.drop("video", row.id)
    db.delete(row)


def _forget_backup(db: Session, row: Backup) -> None:
    originals.drop_thumbnail(row.id)
    db.delete(row)


def _forget_audio(db: Session, row: AudioFile) -> None:
    db.delete(row)


# Rows with a unique path that a scan can make again, so one already at a target gives way.
_REPLACEABLE: tuple[tuple[type, str, Callable], ...] = (
    (File, "path", _forget_file),
    (ImageFile, "path", forget_image_row),
    (AudioFile, "path", _forget_audio),
    (Backup, "backup_path", _forget_backup),
)

# Library rows are never deleted to make room: a unique clash there raises.
_PLAIN: tuple[tuple[type, tuple[str, ...]], ...] = (
    (ImageFile, ("live_clip",)),
    (Backup, ("original_path", "result_path", "clip_backup_path")),
    (LibraryFolder, ("path", "obs_media_start", "obs_audio_start")),
    (Library, ("path",)),
    (ImageLibrary, ("path",)),
    (AudioLibrary, ("path",)),
    (Show, ("folder",)),
    (ShowVideo, ("path",)),
)

_PATH_SETTINGS = (BASE_DIR_KEY, "download_dir", "organize_root")

HANDLED: frozenset[str] = frozenset(
    [f"{model.__tablename__}.{column}" for model, column, _ in _REPLACEABLE]
    + [f"{model.__tablename__}.{column}" for model, columns in _PLAIN for column in columns]
    + [f"{model.__tablename__}.filename" for model in (File, ImageFile, AudioFile)]
)

EXEMPT: dict[str, str] = {
    "downloads.output_dir": "history of where a download went",
    "downloads.output_path": "history of what a download wrote",
    "gallery_downloads.output_dir": "history of where a gallery went",
}


def _moved(moves: PathMap, path: str | None) -> str | None:
    """The new value of a stored path, or None when there is nothing to write."""
    new = moves.apply(path) if path else None
    return new if new != path else None


def _repath_replaceable(
    db: Session, model: type, column: str, forget: Callable, moves: PathMap
) -> None:
    rows = db.query(model).all()
    moving = {row: new for row in rows if (new := _moved(moves, getattr(row, column)))}
    targets = set(moving.values())
    for row in rows:
        if row not in moving and getattr(row, column) in targets:
            forget(db, row)
    # The unit of work would run the updates before these deletes and hit UNIQUE.
    db.flush()
    for row, new in moving.items():
        setattr(row, column, new)
        if hasattr(row, "filename"):
            row.filename = os.path.basename(new)


def _repath_plain(db: Session, model: type, columns: tuple[str, ...], moves: PathMap) -> None:
    for row in db.query(model).all():
        for column in columns:
            if new := _moved(moves, getattr(row, column)):
                setattr(row, column, new)


def _repath_json(db: Session, key: str, moves: PathMap, only: str | None = None) -> None:
    """Rewrite the string values of a JSON object setting, or just the one under `only`."""
    setting = db.get(Setting, key)
    if not setting:
        return
    try:
        data = json.loads(setting.value)
    except json.JSONDecodeError:
        return
    if not isinstance(data, dict):
        return
    changed = {
        name: new
        for name, value in data.items()
        if (only is None or name == only)
        and isinstance(value, str)
        and (new := _moved(moves, value))
    }
    if changed:
        setting.value = json.dumps(data | changed)


def _repath_settings(db: Session, moves: PathMap) -> None:
    for key in _PATH_SETTINGS:
        if (setting := db.get(Setting, key)) and (new := _moved(moves, setting.value)):
            setting.value = new
    _repath_json(db, LIST_DIRS_KEY, moves)
    _repath_json(db, OPTIONS_KEY, moves, only="baseDir")


def repath_main(db: Session, moves: PathMap) -> None:
    """Point every main-database row and setting at the moved files. Flushes, does not commit;
    a second run with the same map changes nothing."""
    for model, column, forget in _REPLACEABLE:
        _repath_replaceable(db, model, column, forget, moves)
    for model, columns in _PLAIN:
        _repath_plain(db, model, columns, moves)
    _repath_settings(db, moves)
    db.flush()
