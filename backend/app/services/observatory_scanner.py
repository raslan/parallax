"""Observatory's scanner: walks the root and keeps the `obs_entry` index true to it.

Read-only on the media root. Keys are written exactly as `normalize_rel` writes user-data keys
(NFC, "/" separators, "" for the root folder) so favorites match. A file that vanishes has its row
(and waveform peaks) and its favorite deleted, so a renamed folder does not linger; names and
covers live in their own tables and survive. An unreachable or suspiciously empty root changes
nothing at all, and nothing under an unreadable folder, or in a folder holding a file it could not
inspect, is touched. A folder that is gone, or lists empty, is gone: its rows go.
"""

import contextlib
import logging
import os
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Literal

from PIL import Image
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.models.observatory import (
    ObsEntry,
    ObsFavorite,
    ObsFolderAlias,
    ObsFolderCover,
    ObsPeaks,
    ObsRoot,
)
from app.services import audio_scanner, media_length, scanner
from app.services.image_exif import read_exif
from app.services.image_formats import displayed_size
from app.services.observatory_keys import name_key
from app.services.observatory_roots import is_live
from app.services.observatory_user_data import InvalidRelPath, normalize_rel
from app.services.sandbox_common import is_hidden, kind_of

logger = logging.getLogger(__name__)

BATCH_SIZE = 300


@dataclass
class EntryRecord:
    rel_path: str
    folder: str
    name: str
    kind: str  # "video" | "image" | "audio"
    size: int
    mtime: float
    width: int | None = None
    height: int | None = None
    duration: float | None = None
    orientation: int | None = None
    taken_at: float | None = None
    missing: bool = False
    disk_rel: str | None = None  # raw on-disk relative path, only when it differs from rel_path
    # The probe read the file. Then every metadata field below is the truth, even a null one (a
    # file that lost its date tag has no date any more); a failed probe says nothing, so the row
    # keeps what an earlier scan learned.
    probed: bool = False
    length_checked: bool = False  # audio: `duration` is the real length, not a guess


@dataclass
class ScanResult:
    added: int = 0
    updated: int = 0
    removed: int = 0
    favorites_removed: int = 0  # stars of files that no longer exist
    names_removed: int = 0  # folder names and covers of folders that no longer exist
    status: Literal["ok", "unavailable"] = "ok"
    # Files left out: a name that cannot be a key (backslash, control character) or a second
    # file whose NFC key an earlier file already took.
    skipped: int = 0
    total: int = 0  # files seen on disk
    cancelled: bool = False


@dataclass
class _Item:
    rel: str
    path: str
    kind: str
    size: int
    mtime: float
    disk_rel: str | None


@dataclass
class _Walk:
    items: list[_Item] = field(default_factory=list)
    unreadable: list[str] = field(default_factory=list)  # folders we could not list
    # Folders holding an entry we could list but not inspect (permissions, a flaky mount): the
    # files directly in them are kept, never taken for deleted.
    unsure: set[str] = field(default_factory=set)
    skipped: int = 0
    root_ok: bool = True
    cancelled: bool = False


def _walk(root: str, should_cancel: Callable[[], bool]) -> _Walk:
    """List every visible media file. No hidden entries, no symlinks, nothing outside the root."""
    walk = _Walk()
    if not root or not os.path.isdir(root):
        walk.root_ok = False
        return walk
    stack = [""]  # raw (on-disk) relative folder paths
    taken: set[str] = set()
    while stack:
        if should_cancel():
            walk.cancelled = True
            return walk
        folder = stack.pop()
        here = os.path.join(root, folder) if folder else root
        try:
            with os.scandir(here) as it:
                entries = list(it)
        except OSError:
            if folder == "":
                walk.root_ok = False
                return walk
            walk.unreadable.append(normalize_rel(folder))  # keys are NFC
            continue
        for entry in entries:
            if is_hidden(entry.name):
                continue
            try:
                if entry.is_symlink():
                    continue
                is_dir = entry.is_dir(follow_symlinks=False)
                is_file = entry.is_file(follow_symlinks=False)
            except OSError:
                # Could be a folder we cannot even tell is one: keep it, and all under it.
                walk.unsure.add(normalize_rel(folder))
                with contextlib.suppress(InvalidRelPath):
                    walk.unreadable.append(
                        normalize_rel(f"{folder}/{entry.name}" if folder else entry.name)
                    )
                continue
            raw = f"{folder}/{entry.name}" if folder else entry.name
            try:
                rel = normalize_rel(raw)
            except InvalidRelPath:
                walk.skipped += 1
                continue
            if is_dir:
                stack.append(raw)
                continue
            kind = kind_of(entry.name)
            if not is_file or kind == "other":
                continue
            if rel in taken:  # NFC and NFD spellings of one name: the first file wins
                walk.skipped += 1
                continue
            try:
                st = entry.stat(follow_symlinks=False)
            except OSError:
                walk.unsure.add(normalize_rel(folder))
                continue
            taken.add(rel)
            disk_rel = raw if raw != rel else None
            walk.items.append(_Item(rel, entry.path, kind, st.st_size, st.st_mtime, disk_rel))
    return walk


def _probe_video(path: str) -> dict:
    meta = scanner.probe_metadata(path)
    if not meta["probe_ok"]:
        return {}
    taken = meta["file_date"] if meta["file_date"] != meta["file_mtime"] else None
    return {
        "width": meta["file_width"],
        "height": meta["file_height"],
        "duration": meta["duration"],
        "taken_at": taken,
    }


def _probe_audio(path: str) -> dict:
    meta = audio_scanner.probe_audio_metadata_guarded(path)
    if not meta["probe_ok"]:
        return {}
    # Like a video: a content date only when the file carries one (not just its mtime).
    taken = meta["file_date"] if meta["file_date"] != meta["file_mtime"] else None
    return {
        "duration": meta["duration"],
        "taken_at": taken,
        "length_checked": meta["length_checked"],
    }


def _probe_image(path: str) -> dict:
    """Header read only: size, EXIF orientation and date. Never decodes the pixels."""
    with Image.open(path) as img:
        width, height, orientation = displayed_size(img)
        taken = read_exif(img).date
    return {"width": width, "height": height, "orientation": orientation, "taken_at": taken}


def _probe(kind: str, path: str) -> dict:
    if kind == "video":
        return _probe_video(path)
    if kind == "audio":
        return _probe_audio(path)
    return _probe_image(path)


def _record(item: _Item) -> EntryRecord:
    """One file's record. A failing probe costs only the metadata, never the entry."""
    folder, _, name = item.rel.rpartition("/")
    rec = EntryRecord(
        item.rel, folder, name, item.kind, item.size, item.mtime, disk_rel=item.disk_rel
    )
    try:
        fields = _probe(item.kind, item.path)
    except Exception:  # noqa: BLE001 - zero-byte, corrupt or vanished: record it unprobed
        logger.debug("probe failed for %s", item.path, exc_info=True)
        return rec
    for key, value in fields.items():
        setattr(rec, key, value)
    rec.probed = bool(fields)  # an empty dict is a probe that failed without raising
    return rec


def iter_entries(root: str) -> Iterator[EntryRecord]:
    """Every visible media file under `root` as a probed record (no database involved)."""
    for item in _walk(root, lambda: False).items:
        yield _record(item)


_META_FIELDS = ("width", "height", "duration", "orientation", "taken_at")


def _apply(row: ObsEntry, rec: EntryRecord) -> None:
    row.folder, row.name, row.kind = rec.folder, rec.name, rec.kind
    row.name_key = name_key(rec.name)
    row.size, row.mtime, row.missing = rec.size, rec.mtime, False
    row.disk_rel = rec.disk_rel
    row.length_checked = rec.length_checked
    for key in _META_FIELDS:
        value = getattr(rec, key)
        if rec.probed or value is not None:  # a failed re-probe keeps what was learned before
            setattr(row, key, value)


def scan_root(
    root_id: int,
    db: Session,
    should_cancel: Callable[[], bool],
    on_progress: Callable[[int, int, str], None] | None = None,
    refresh: bool = False,
) -> ScanResult:
    """Scan the folder the `obs_root` row `root_id` points at; only that root's rows change.

    `refresh` re-probes every file, changed or not, and updates its row in place: nothing is
    deleted, so stars, names and covers stay, and a failed re-probe keeps what is known."""
    row = db.get(ObsRoot, root_id)
    root = row.path if row is not None else ""
    db.commit()  # end the read transaction: nothing is held while the folder is walked
    walk = _walk(root, should_cancel)
    if walk.cancelled:
        return ScanResult(cancelled=True)
    if not walk.root_ok:
        return ScanResult(status="unavailable")

    existing = {
        rel: (size, mtime, missing, disk_rel)
        for rel, size, mtime, missing, disk_rel in db.execute(
            select(
                ObsEntry.rel_path,
                ObsEntry.size,
                ObsEntry.mtime,
                ObsEntry.missing,
                ObsEntry.disk_rel,
            ).where(ObsEntry.root_id == root_id)
        )
    }
    # Audio catalogued before lengths were checked: read once more, though unchanged.
    unchecked = {
        rel
        for rel in db.scalars(
            select(ObsEntry.rel_path).where(
                ObsEntry.root_id == root_id,
                ObsEntry.kind == "audio",
                ObsEntry.length_checked.is_not(True),
            )
        )
        if os.path.splitext(rel)[1].lower() in audio_scanner.GUESSABLE_EXTENSIONS
    }
    has_stars = bool(
        db.scalar(select(ObsFavorite.rel_path).where(ObsFavorite.root_id == root_id).limit(1))
    )
    db.commit()  # end the read transaction: nothing is held while files are probed
    if not walk.items and (existing or has_stars):
        # Mounted but empty, or a kept library added back while its drive is missing: a folder
        # that lists nothing proves nothing, so touch no row and no star.
        return ScanResult(status="unavailable")

    result = ScanResult(skipped=walk.skipped, total=len(walk.items))
    # Rows with no added time are stamped with this, so files found later in the scan sort above.
    scan_started = time.time()
    todo = [
        i
        for i in walk.items
        if refresh
        or i.rel in unchecked
        or (cur := existing.get(i.rel)) is None
        or cur != (i.size, i.mtime, False, i.disk_rel)
    ]
    done = 0
    for start in range(0, len(todo), BATCH_SIZE):
        if should_cancel() or not is_live(db, root_id):  # removed meanwhile: write nothing more
            result.cancelled = True
            return result
        batch = todo[start : start + BATCH_SIZE]
        records = [
            _record(i)
            if (
                refresh
                or i.rel in unchecked
                or i.rel not in existing
                or existing[i.rel][:2] != (i.size, i.mtime)
            )
            else None
            for i in batch
        ]
        for item, rec in zip(batch, records, strict=True):
            if item.rel not in existing:
                db.add(ObsEntry(root_id=root_id, added_at=time.time(), **_fields(rec)))
                result.added += 1
                continue
            entry = db.get(ObsEntry, (root_id, item.rel))
            if entry is None:
                continue
            if rec is None:  # unchanged on disk: back from missing, or its on-disk spelling moved
                entry.missing = False
                entry.disk_rel = item.disk_rel
            else:
                before = entry.duration
                _apply(entry, rec)
                if rec.kind == "audio" and media_length.length_moved(before, entry.duration):
                    db.execute(  # its waveform was drawn against the old length
                        delete(ObsPeaks).where(
                            ObsPeaks.root_id == root_id, ObsPeaks.rel_path == item.rel
                        )
                    )
            result.updated += 1
        db.commit()
        done += len(batch)
        if on_progress:
            on_progress(done, len(todo), batch[-1].rel)

    # A row from before `added_at` existed has no "first seen" time; this scan is the first
    # that can say when it saw it, so every scan (changed files or not) stamps those rows. They
    # get the moment the scan began, not now: files this very scan inserted came after them.
    db.execute(
        update(ObsEntry)
        .where(ObsEntry.root_id == root_id, ObsEntry.added_at.is_(None))
        .values(added_at=scan_started)
    )
    db.commit()

    seen = {i.rel for i in walk.items}

    def vanished(rel: str) -> bool:
        """Gone for certain: not seen, and not under a folder the walk could not read."""
        return (
            rel not in seen
            and rel.rpartition("/")[0] not in walk.unsure
            and not any(rel.startswith(f"{d}/") for d in walk.unreadable)
        )

    gone = [rel for rel in existing if vanished(rel)]
    for start in range(0, len(gone), 500):
        if should_cancel() or not is_live(db, root_id):
            result.cancelled = True
            return result
        chunk = gone[start : start + 500]
        db.execute(
            delete(ObsEntry).where(ObsEntry.root_id == root_id, ObsEntry.rel_path.in_(chunk))
        )
        db.execute(
            delete(ObsPeaks).where(ObsPeaks.root_id == root_id, ObsPeaks.rel_path.in_(chunk))
        )
        db.commit()
        result.removed += len(chunk)
    # A star of a file that no longer exists goes too (a renamed folder would otherwise leave its
    # old name in Favorites for good). Names and covers are not stars and stay.
    starred = db.scalars(select(ObsFavorite.rel_path).where(ObsFavorite.root_id == root_id)).all()
    stale = [rel for rel in starred if vanished(rel)]
    db.commit()  # end the read: a scan never leaves a transaction open behind it
    for start in range(0, len(stale), 500):
        if should_cancel() or not is_live(db, root_id):
            result.cancelled = True
            return result
        chunk = stale[start : start + 500]
        db.execute(
            delete(ObsFavorite).where(
                ObsFavorite.root_id == root_id, ObsFavorite.rel_path.in_(chunk)
            )
        )
        db.commit()
        result.favorites_removed += len(chunk)
    _drop_names_of_gone_folders(db, root_id, result, should_cancel)
    return result


def _drop_names_of_gone_folders(db, root_id: int, result: ScanResult, should_cancel) -> None:
    """Delete the display names and covers of folders that no longer hold anything. A folder
    exists while an entry sits in or under it, and entries kept for an unreadable folder are still
    rows, so those folders (and their names) stay."""
    live: set[str] = set()
    for (folder,) in db.execute(
        select(ObsEntry.folder).where(ObsEntry.root_id == root_id).distinct()
    ):
        while folder:
            live.add(folder)
            folder = folder.rpartition("/")[0]
    for model in (ObsFolderAlias, ObsFolderCover):
        named = db.scalars(select(model.folder).where(model.root_id == root_id)).all()
        stale = [f for f in named if f and f not in live]
        db.commit()  # end the read
        for start in range(0, len(stale), 500):
            if should_cancel() or not is_live(db, root_id):
                result.cancelled = True
                return
            chunk = stale[start : start + 500]
            db.execute(delete(model).where(model.root_id == root_id, model.folder.in_(chunk)))
            db.commit()
            result.names_removed += len(chunk)


def _fields(rec: EntryRecord) -> dict:
    return {
        "rel_path": rec.rel_path,
        "folder": rec.folder,
        "name": rec.name,
        "name_key": name_key(rec.name),
        "kind": rec.kind,
        "size": rec.size,
        "mtime": rec.mtime,
        "width": rec.width,
        "height": rec.height,
        "duration": rec.duration,
        "orientation": rec.orientation,
        "taken_at": rec.taken_at,
        "missing": False,
        "disk_rel": rec.disk_rel,
        "length_checked": rec.length_checked,
    }
