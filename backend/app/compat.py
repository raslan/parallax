"""Backwards compatibility: every shim that carries data an older release left behind.

Each one reads the old shape and maps it to the new one; nothing here is part of the current
design. Add new shims here, never inline, and list them in `docs/agent/areas/backwards-compat.md`.

- `make_folder_ids_permanent`: a `library_folders` table made before it was AUTOINCREMENT.
- `adopt_quarantined_images`: v4 image "quarantine" (`_quarantine/`, rows marked `quarantined`)
  becomes Originals records.
- `adopt_flat_originals`: v4 video and audio backups (`_originals/<name>`, no record) get a
  record and move into `_originals/<kind>/`.
- `drop_old_thumbnail_caches`: the id-keyed JPEGs of the Files pages and the hash-keyed WebPs of
  Observatory (two caches) give way to one (`thumbs`); the old folders are only deleted.
- `import_observatory_choices`: favorites, names and covers of v4 Observatory roots
  (`obs_root`, `obs_favorite`, ...) are copied to the library folder at the same path.

Every shim is idempotent, never overwrites a choice made in this version, and leaves the old
data in place when it is a database table.
"""

import contextlib
import logging
import os
import shutil
import threading
from typing import Any

from sqlalchemy import inspect, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

_FLAT_ORIGINALS_DONE = "compat_flat_originals"
_OBS_MARK = "compat_import:{root}:{folder}"


def make_folder_ids_permanent(raw) -> None:
    """Rebuild `library_folders` with AUTOINCREMENT when an older file made it without, so a
    forgotten folder's id is never reused. Rows keep their ids; foreign keys are off for the swap.
    """
    from typing import cast

    from sqlalchemy import MetaData, Table, insert, select
    from sqlalchemy.dialects import sqlite
    from sqlalchemy.schema import CreateTable

    from app.models.library_folder import LibraryFolder

    table = cast(Table, LibraryFolder.__table__)
    cur = raw.cursor()
    cur.execute("SELECT sql FROM sqlite_master WHERE name='library_folders'")
    current = (cur.fetchone() or ("",))[0] or ""
    if current and "AUTOINCREMENT" not in current.upper():
        dialect = sqlite.dialect()
        old = table.to_metadata(MetaData())
        new = table.to_metadata(MetaData(), name="library_folders_new")
        copy = insert(new).from_select([c.name for c in new.columns], select(old))
        cur.execute("PRAGMA foreign_keys=OFF")
        cur.execute(str(CreateTable(new).compile(dialect=dialect)))
        cur.execute(str(copy.compile(dialect=dialect)))
        cur.execute("DROP TABLE library_folders")
        cur.execute("ALTER TABLE library_folders_new RENAME TO library_folders")
        raw.commit()
        cur.execute("PRAGMA foreign_keys=ON")
    cur.close()


def adopt_quarantined_images(db: Session) -> int:
    """Turn each image v4 quarantined into an Originals record, then forget its catalogue row.

    The photo (and a Live Photo's clip beside it) moves from `<folder>/_quarantine/` to
    `<folder>/_originals/image/` and Restore puts it back in `<folder>` under its own name. A row
    whose file is gone is only dropped. Returns how many were adopted.
    """
    from app.models.image import ImageFile
    from app.services import image_scanner, originals

    adopted = 0
    emptied: set[str] = set()
    for row in db.query(ImageFile).filter(ImageFile.status == "quarantined").all():
        try:
            if os.path.isfile(row.path):
                emptied.add(os.path.dirname(row.path))
                originals.back_up(
                    db,
                    "image",
                    row.path,
                    clip_path=_sibling_clip(row.path),
                    original_path=os.path.join(
                        os.path.dirname(os.path.dirname(row.path)), row.filename
                    ),
                )
                adopted += 1
            image_scanner.forget_image_row(db, row)
            db.commit()
        except (OSError, SQLAlchemyError):
            db.rollback()
            logger.warning("Could not adopt the quarantined image %s", row.path, exc_info=True)
    for folder in emptied:
        with contextlib.suppress(OSError):
            os.rmdir(folder)
    return adopted


def _sibling_clip(photo: str) -> str | None:
    stem = os.path.splitext(photo)[0]
    for ext in (".mov", ".MOV", ".Mov"):
        if os.path.isfile(stem + ext):
            return stem + ext
    return None


def adopt_flat_originals(db: Session, root: str) -> int:
    """Record every v4 backup under `root`: a media file directly inside an `_originals` folder.

    It moves to `_originals/<kind>/` and Restore puts it back beside that folder under the
    name it has now. Returns how many were adopted.
    """
    from app.services import originals
    from app.services.common import is_ignored_dir, is_ignored_media_name
    from app.services.sandbox_common import kind_of

    adopted = 0
    for dirpath, dirs, _files in os.walk(root):
        if originals.ROOT in dirs:
            backups = os.path.join(dirpath, originals.ROOT)
            for name in sorted(os.listdir(backups)):
                path = os.path.join(backups, name)
                kind = kind_of(name)
                if kind == "other" or is_ignored_media_name(name) or not os.path.isfile(path):
                    continue
                try:
                    originals.back_up(db, kind, path, original_path=os.path.join(dirpath, name))
                    adopted += 1
                except (OSError, SQLAlchemyError):
                    db.rollback()
                    logger.warning("Could not adopt the old backup %s", path, exc_info=True)
        dirs[:] = [d for d in dirs if not is_ignored_dir(d)]
    return adopted


def _library_roots(db: Session) -> list[str]:
    from app.models.audio_library import AudioLibrary
    from app.models.image_library import ImageLibrary
    from app.models.library import Library

    paths = {p for model in (Library, ImageLibrary, AudioLibrary) for (p,) in db.query(model.path)}
    return sorted(p for p in paths if os.path.isdir(p))


def adopt_all_flat_originals(db: Session) -> int:
    """`adopt_flat_originals` over every library, once: later runs only happen for a new folder."""
    from app.models.settings import get_setting, set_setting

    if get_setting(db, _FLAT_ORIGINALS_DONE, "") == "1":
        return 0
    adopted = sum(adopt_flat_originals(db, root) for root in _library_roots(db))
    set_setting(db, _FLAT_ORIGINALS_DONE, "1")
    return adopted


def _inside(parent: str, path: str) -> str | None:
    """`path` relative to `parent` ("" for the same folder), or None when it is not inside."""
    from app.services.library_folders import folder_key

    base, target = folder_key(parent), folder_key(path)
    if not target.startswith(base):
        return None
    return target[len(base) :].strip(os.sep).replace(os.sep, "/")


def _remap(rel: str | None, shift: tuple[str, str]) -> str | None:
    """A key of the old root as the new folder spells it. `shift` is (prefix to drop, prefix to
    add); None when the key lies outside the new folder."""
    if rel is None:
        return None
    drop, add = shift
    if drop:
        if rel != drop and not rel.startswith(drop + "/"):
            return None
        rel = rel[len(drop) :].strip("/")
    return "/".join(p for p in (add, rel) if p)


def import_observatory_choices(
    db: Session, engine: Any = None, folder_id: int | None = None
) -> int:
    """Copy favorites, names and covers of v4 Observatory roots to the library folders that
    cover the same files, once per pair. Returns how many rows were copied."""
    from app.models.library_folder import LibraryFolder
    from app.observatory_db import obs_engine
    from app.services.observatory_keys import InvalidRelPath, normalize_rel

    engine = engine or obs_engine
    with engine.connect() as conn:
        if "obs_root" not in inspect(conn).get_table_names():
            return 0
        roots = conn.execute(text("SELECT id, path, audio_start FROM obs_root")).all()
    folders = db.query(LibraryFolder).filter(LibraryFolder.removed_at.is_(None))
    if folder_id is not None:
        folders = folders.filter(LibraryFolder.id == folder_id)
    copied = 0
    for root_id, root_path, audio_start in roots:
        for folder in folders.all():
            into = _inside(root_path, folder.path)  # the folder lies in the old root
            out_of = _inside(folder.path, root_path)  # the old root lies in the folder
            if into is None and out_of is None:
                continue
            shift = (into, "") if into is not None else ("", out_of or "")

            def key(rel: str | None, shift=shift) -> str | None:
                try:
                    return _remap(None if rel is None else normalize_rel(rel), shift)
                except InvalidRelPath:
                    return None

            mark = _OBS_MARK.format(root=root_id, folder=folder.id)
            with engine.begin() as conn:
                if conn.execute(text("SELECT 1 FROM obs_meta WHERE key = :k"), {"k": mark}).first():
                    continue
                copied += _copy_choices(conn, root_id, folder.id, key)
                conn.execute(
                    text("INSERT INTO obs_meta (key, value) VALUES (:k, '1')"), {"k": mark}
                )
            if audio_start and not folder.obs_audio_start and os.path.isdir(audio_start):
                if _inside(folder.path, audio_start) is not None:
                    folder.obs_audio_start = audio_start
                    db.commit()
    return copied


def _copy_choices(conn, root_id: int, folder_id: int, key) -> int:
    copied = 0
    tables = set(inspect(conn).get_table_names())
    if "obs_favorite" in tables:
        for rel, created in conn.execute(
            text("SELECT rel_path, created_at FROM obs_favorite WHERE root_id = :r"), {"r": root_id}
        ):
            new = key(rel)
            if new:
                copied += conn.execute(
                    text(
                        "INSERT OR IGNORE INTO obs_lib_favorite (folder_id, rel_path, created_at) "
                        "VALUES (:f, :p, :c)"
                    ),
                    {"f": folder_id, "p": new, "c": created},
                ).rowcount
    if "obs_folder_alias" in tables:
        for folder, name in conn.execute(
            text("SELECT folder, name FROM obs_folder_alias WHERE root_id = :r"), {"r": root_id}
        ):
            new = key(folder)
            if new is not None:
                copied += conn.execute(
                    text(
                        "INSERT OR IGNORE INTO obs_lib_alias (folder_id, folder, name) "
                        "VALUES (:f, :d, :n)"
                    ),
                    {"f": folder_id, "d": new, "n": name},
                ).rowcount
    if "obs_folder_cover" in tables:
        for folder, cover, color in conn.execute(
            text("SELECT folder, cover_rel_path, color FROM obs_folder_cover WHERE root_id = :r"),
            {"r": root_id},
        ):
            new = key(folder)
            if new is not None:
                copied += conn.execute(
                    text(
                        "INSERT OR IGNORE INTO obs_lib_cover "
                        "(folder_id, folder, cover_rel_path, color) VALUES (:f, :d, :c, :k)"
                    ),
                    {"f": folder_id, "d": new, "c": key(cover), "k": color},
                ).rowcount
    return copied


def drop_old_thumbnail_caches() -> int:
    """Delete the thumbnail folders an older version kept (they are made again, by `thumbs`, when
    a file is viewed). Returns how many files went."""
    from app.config import DATA_DIR

    removed = 0
    for name in ("thumbnails", "image-thumbnails", "observatory-thumbnails"):
        folder = os.path.join(DATA_DIR, name)
        if os.path.isdir(folder):
            removed += sum(len(files) for _, _, files in os.walk(folder))
            shutil.rmtree(folder, ignore_errors=True)
    return removed


def at_start() -> None:
    """Run at every start: Observatory choices now, old backups in the background."""
    from app.database import SessionLocal

    try:
        with SessionLocal() as db:
            import_observatory_choices(db)
    except SQLAlchemyError:
        logger.warning("Could not import the old Observatory choices", exc_info=True)
    threading.Thread(target=_adopt_in_background, daemon=True, name="compat-originals").start()


def _adopt_in_background() -> None:
    from app.database import SessionLocal

    try:
        gone = drop_old_thumbnail_caches()
        if gone:
            logger.info("Compat: deleted %d thumbnails of an older version", gone)
        with SessionLocal() as db:
            adopted = adopt_all_flat_originals(db)
        if adopted:
            logger.info("Compat: recorded %d backups from an older version", adopted)
    except Exception:
        logger.exception("Compat: could not record the old backups")


def for_new_folder(folder_id: int, path: str) -> None:
    """A folder was added or restored: bring in what an older version left in it."""
    from app.database import SessionLocal
    from app.services import observatory_data

    def run() -> None:
        try:
            with SessionLocal() as db:
                adopt_flat_originals(db, path)
        except Exception:
            logger.exception("Compat: could not record the old backups in %s", path)
        observatory_data.fingerprint_favorites(folder_id)  # the choices imported below

    with SessionLocal() as db:
        import_observatory_choices(db, folder_id=folder_id)
    threading.Thread(target=run, daemon=True, name="compat-folder").start()
