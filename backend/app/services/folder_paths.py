"""Rewrite every stored path after a folder or file moved on disk. Records keep their ids."""

import json
import os
import unicodedata
from collections.abc import Callable, Iterable, Mapping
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

Segments = tuple[str, ...]


def _as_spelled(path: str) -> Segments:
    return tuple(path.rstrip("/").split("/"))


def _nfc(path: str) -> Segments:
    return _as_spelled(unicodedata.normalize("NFC", path))


def _match(
    path: str, wanted: Segments, files: Mapping[Segments, str], dirs: Mapping[Segments, str]
) -> str | None:
    if exact := files.get(wanted):
        return exact
    for depth in range(len(wanted), 0, -1):
        if new := dirs.get(wanted[:depth]):
            tail = path.split("/")[depth:]
            return "/".join([new.rstrip("/"), *tail]) if tail else new
    return None


@dataclass(frozen=True)
class PathMap:
    """Overlapping maps (a new key that is also an old key) are unsupported: merges refuse them."""

    dirs: Mapping[str, str] = field(default_factory=dict)  # old abs dir -> new: moves the subtree
    files: Mapping[str, str] = field(default_factory=dict)  # old abs file -> new: wins over dirs
    # old abs dir a merge removes -> new: moves folder-valued data only, never a file row or key
    folders: Mapping[str, str] = field(default_factory=dict)
    fresh: frozenset[str] = frozenset()  # new dirs a merge creates: nothing there is worth keeping

    @cached_property
    def for_folders(self) -> "PathMap":
        """The map to use on a value that names a directory."""
        return PathMap(dirs={**self.folders, **self.dirs}, files=self.files)

    @cached_property
    def _spelled(self) -> tuple[dict[Segments, str], dict[Segments, str]]:
        return (
            {_as_spelled(old): new for old, new in self.files.items()},
            {_as_spelled(old): new for old, new in self.dirs.items()},
        )

    @cached_property
    def _folded(self) -> tuple[dict[Segments, str], dict[Segments, str]]:
        return (
            {_nfc(old): new for old, new in self.files.items()},
            {_nfc(old): new for old, new in self.dirs.items()},
        )

    def apply(self, path: str) -> str | None:
        """Where `path` is now, or None when unaffected. Below a moved folder, `path` keeps its
        own spelling."""
        if new := _match(path, _as_spelled(path), *self._spelled):
            return new
        new = _match(path, _nfc(path), *self._folded)
        # A file under its own spelling is a look-alike of the moved one, not the moved one.
        return new if new and not os.path.lexists(path) else None

    def inverted(self) -> "PathMap":
        """The undo. Exact only for a map built as `repath_main` requires, keys as on disk."""
        return PathMap(
            dirs={new: old for old, new in self.dirs.items()},
            files={new: old for old, new in self.files.items()},
            folders={new: old for old, new in self.folders.items()},
            fresh=frozenset(self.folders),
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

_FILE_VALUES: tuple[tuple[type, tuple[str, ...]], ...] = (
    (ImageFile, ("live_clip",)),
    (Backup, ("original_path", "result_path", "clip_backup_path")),
    (ShowVideo, ("path",)),
)

# Library rows are never deleted to make room: a unique clash there raises.
_FOLDER_VALUES: tuple[tuple[type, tuple[str, ...]], ...] = (
    (LibraryFolder, ("path", "obs_media_start", "obs_audio_start")),
    (Library, ("path",)),
    (ImageLibrary, ("path",)),
    (AudioLibrary, ("path",)),
    (Show, ("folder",)),
)

_PATH_SETTINGS = (BASE_DIR_KEY, "download_dir", "organize_root")

HANDLED: frozenset[str] = frozenset(
    [f"{model.__tablename__}.{column}" for model, column, _ in _REPLACEABLE]
    + [
        f"{model.__tablename__}.{column}"
        for model, columns in _FILE_VALUES + _FOLDER_VALUES
        for column in columns
    ]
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


def _stored(db: Session, model: type, columns: tuple[str, ...]) -> list:
    """(id, *columns) of every row: far cheaper than loading the rows, and few of them move."""
    db.flush()  # autoflush is off, and an earlier pass may have changed these columns
    return db.query(model.id, *(getattr(model, column) for column in columns)).all()


def _rows(db: Session, model: type, ids: Iterable[int]) -> dict:
    wanted = list(ids)
    found = {}
    for start in range(0, len(wanted), 900):  # SQLite limits the variables of one query
        chunk = wanted[start : start + 900]
        found |= {row.id: row for row in db.query(model).filter(model.id.in_(chunk))}
    return found


def _repath_replaceable(
    db: Session, model: type, column: str, forget: Callable, moves: PathMap
) -> None:
    stored = _stored(db, model, (column,))
    moving = {row_id: new for row_id, path in stored if (new := _moved(moves, path))}
    targets = set(moving.values())
    stale = [row_id for row_id, path in stored if row_id not in moving and path in targets]
    rows = _rows(db, model, [*stale, *moving])
    for row_id in stale:
        forget(db, rows[row_id])
    # The unit of work would run the updates before these deletes and hit UNIQUE.
    db.flush()
    for row_id, new in moving.items():
        row = rows[row_id]
        setattr(row, column, new)
        if hasattr(row, "filename"):
            row.filename = os.path.basename(new)


def _repath_plain(db: Session, model: type, columns: tuple[str, ...], moves: PathMap) -> None:
    changed = {}
    for row_id, *values in _stored(db, model, columns):
        pairs = zip(columns, values, strict=True)
        if new := {column: path for column, value in pairs if (path := _moved(moves, value))}:
            changed[row_id] = new
    for row_id, row in _rows(db, model, changed).items():
        for column, path in changed[row_id].items():
            setattr(row, column, path)


def _repath_origins(db: Session, moves: PathMap) -> None:
    """An original whose file is gone names no moved file, only a folder that may be removed."""
    removed = PathMap(dirs=moves.folders)
    changed = {}
    for row_id, path in _stored(db, Backup, ("original_path",)):
        parent, name = os.path.split(path)
        if new := removed.apply(parent):
            changed[row_id] = os.path.join(new, name)
    for row_id, row in _rows(db, Backup, changed).items():
        row.original_path = changed[row_id]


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
    """Point stored paths at moved files; flushes, no commit, safe to rerun. Call AFTER the disk
    move: every key was really moved and no target existed before, so a row at a target is stale.
    Merges pass walked `files` and the removed `folders` (`dirs` only for directory symlinks);
    renames pass `dirs`."""
    for model, column, forget in _REPLACEABLE:
        _repath_replaceable(db, model, column, forget, moves)
    for model, columns in _FILE_VALUES:
        _repath_plain(db, model, columns, moves)
    _repath_origins(db, moves)
    for model, columns in _FOLDER_VALUES:
        _repath_plain(db, model, columns, moves.for_folders)
    _repath_settings(db, moves.for_folders)
    db.flush()
