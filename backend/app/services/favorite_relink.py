"""Give a star back to its file after it was renamed or moved outside Parallax."""

import logging
import os
import unicodedata

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import database, observatory_db
from app.models.audio_file import AudioFile
from app.models.file import File
from app.models.image import ImageFile
from app.models.library_folder import LibraryFolder
from app.models.observatory import ObsLibFavorite
from app.observatory_db import ObsSession
from app.services import folder_journal
from app.services import observatory_data as data
from app.services.common import apply_lock, now
from app.services.observatory_keys import InvalidRelPath, normalize_rel

logger = logging.getLogger(__name__)


def _candidates(main: Session, root: str, sizes: set[int]) -> dict[str, tuple[int, str]]:
    """Catalogued files under `root` with one of `sizes`, as key -> (size, path on disk)."""
    prefix = root.rstrip("/") + "/"
    found: dict[str, tuple[int, str]] = {}
    for model in (File, ImageFile, AudioFile):
        stmt = select(model.path, model.size).where(
            model.path.startswith(prefix, autoescape=True), model.size.in_(sizes)
        )
        for path, size in main.execute(stmt):
            if not path.startswith(prefix):  # LIKE ignores case
                continue
            try:
                found[normalize_rel(path[len(prefix) :])] = (size, path)
            except InvalidRelPath:
                continue
    return found


def _move_star(folder_id: int, root: str, old: str, new: str, byte_hash: str) -> bool:
    # Under the lock a folder change takes, so none can start between the check and the write.
    with apply_lock, database.SessionLocal() as main, ObsSession() as db:
        spellings = (old, unicodedata.normalize("NFD", old))
        back = any(os.path.lexists(os.path.join(root, s)) for s in spellings)
        if back or folder_journal.changing(main, root):
            return False
        row = db.get(ObsLibFavorite, (folder_id, old))
        # A delete by Parallax since the star was read has cleared its fingerprint.
        if row is None or row.byte_hash != byte_hash or db.get(ObsLibFavorite, (folder_id, new)):
            return False
        row.rel_path = new
        db.commit()
    return True


def _same_file(
    star, candidates: dict, taken: set[str], prints: dict, same_name: bool
) -> str | None:
    """The first untaken candidate by path that is the lost star's file, among those with its
    filename or among the others."""
    rel, size, byte_hash = star
    name = os.path.basename(rel)
    for new, (found_size, path) in sorted(candidates.items()):
        if found_size != size or new in taken:
            continue
        if (unicodedata.normalize("NFC", os.path.basename(new)) == name) != same_name:
            continue
        if path not in prints:
            prints[path] = data.fingerprint(path)
        if prints[path] == (size, byte_hash):
            return new
    return None


def _announce(path: str) -> None:
    """Open pages watch the newest `updated_at` of the files, so this makes them read the stars."""
    with database.SessionLocal() as main:
        for model in (File, ImageFile, AudioFile):
            main.execute(update(model).where(model.path == path).values(updated_at=now()))
        main.commit()


def _match(folder_id: int, root: str, lost: list, taken: set[str]) -> int:
    """`lost` is (star, how it is missing) pairs."""
    with database.SessionLocal() as main:
        candidates = _candidates(main, root, {s.size for s, _ in lost})
    prints: dict[str, tuple[int, str] | None] = {}
    waiting = list(lost)
    moved = 0
    # Every star gets its own filename first, so another one cannot take it from under it.
    for same_name in (True, False):
        for star, missing in list(waiting):
            # An emptied folder may be a drive that is away: only the same filename counts.
            if missing == "emptied" and not same_name:
                continue
            new = _same_file(star, candidates, taken, prints, same_name)
            if new is None:
                continue
            waiting.remove((star, missing))
            if _move_star(folder_id, root, star.rel_path, new, star.byte_hash):
                _announce(candidates[new][1])
                taken.add(new)
                moved += 1
    return moved


def _relink(folder_id: int) -> int:
    with database.SessionLocal() as main:
        folder = main.get(LibraryFolder, folder_id)
        if folder is None or folder.removed_at is not None:
            return 0
        root = folder.path
        if not os.path.isdir(root) or folder_journal.changing(main, root):
            return 0
    stmt = (
        select(ObsLibFavorite.rel_path, ObsLibFavorite.size, ObsLibFavorite.byte_hash)
        .where(ObsLibFavorite.folder_id == folder_id)
        .order_by(ObsLibFavorite.created_at, ObsLibFavorite.rel_path)
    )
    with ObsSession() as db:
        stars = db.execute(stmt).all()
    # Empty files are all alike, so they are never matched.
    lost = [
        (s, missing)
        for s in stars
        if s.size and s.byte_hash and (missing := data.locate(root, s.rel_path)[1])
    ]
    return _match(folder_id, root, lost, {s.rel_path for s in stars}) if lost else 0


def relink_favorites(folder_id: int) -> int:
    """Move each star whose file is gone to an unstarred file of the same size and partial hash
    in the same library folder; returns how many moved. Never raises."""
    if observatory_db.newer_schema:
        return 0
    try:
        return _relink(folder_id)
    except Exception:
        logger.exception("could not relink favorites of folder %s", folder_id)
        return 0


def after_rows_changed(folder_id: int | None) -> None:
    """For a watcher apply or a scan of one library folder. Never raises."""
    if folder_id is not None:
        relink_favorites(folder_id)
        data.fingerprint_favorites(folder_id)
