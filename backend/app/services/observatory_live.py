"""Live Photos in Observatory: pairs a photo with its `.mov` clip through `live_photo.find_clips`
(never edited, only read) and caches the answer in the catalogue.

The cache lives on `obs_entry`: an image's `live_clip` + `live_sig` (the image's size and mtime
when it was paired, so a changed photo is paired again), and the clip's `live_of` (the owning
image), which is what the listings use to hide the clip. Reading identifiers costs an exiftool
run, so it happens lazily (`pair_requested`, the `live-clips` route) and after a scan
(`refresh_root`), which reads only photos that have a same-stem `.mov` beside them; every other
photo is marked checked without touching the disk. Nothing here holds a session across a read.
"""

import logging
import os
import stat
from collections.abc import Callable
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.orm import Session, aliased

from app.models.observatory import ObsEntry, ObsRoot
from app.services import live_photo
from app.services.observatory_roots import find_root
from app.services.observatory_user_data import InvalidRelPath, normalize_rel
from app.services.sandbox_common import SandboxError, resolve_inside

logger = logging.getLogger(__name__)

CHUNK = 200


def signature(size: int, mtime: float) -> str:
    return f"{size}:{mtime!r}"


@dataclass(frozen=True)
class Photo:
    rel: str
    disk_rel: str
    sig: str


def _clip_rel(root_path: str, clip: str) -> str | None:
    """The catalogue key of an on-disk clip path, or None if it is not a regular file inside
    the root (a link anywhere on the way is refused)."""
    try:
        real = resolve_inside(root_path, clip)
        if real != os.path.normpath(clip) or not stat.S_ISREG(os.lstat(real).st_mode):
            return None
        rel = os.path.relpath(real, os.path.realpath(root_path))
        return normalize_rel(rel)
    except (SandboxError, OSError, ValueError, InvalidRelPath):
        return None


def find_pairs(root_path: str, photos: list[Photo]) -> dict[str, str | None]:
    """`{photo rel: clip rel or None}` for the photos that could be read. Blocking: reads the
    folder and runs exiftool, so call it with no database session open."""
    on_disk: dict[str, str] = {}
    for photo in photos:
        joined = os.path.join(root_path, photo.disk_rel)
        try:
            real = resolve_inside(root_path, joined)
        except SandboxError:
            continue
        if real == os.path.normpath(joined):
            on_disk[real] = photo.rel
    found = live_photo.find_clips(list(on_disk))
    return {
        rel: _clip_rel(root_path, found[real].path) if real in found else None
        for real, rel in on_disk.items()
    }


def _relink(db: Session, root_id: int, clip_rel: str) -> None:
    """Point the clip's `live_of` at the first present photo that still pairs with it."""
    owner = db.scalar(
        select(func.min(ObsEntry.rel_path)).where(
            ObsEntry.root_id == root_id,
            ObsEntry.kind == "image",
            ObsEntry.missing.is_(False),
            ObsEntry.live_clip == clip_rel,
        )
    )
    clip = db.get(ObsEntry, (root_id, clip_rel))
    if clip is not None:
        clip.live_of = owner


def store(
    db: Session, root_id: int, sigs: dict[str, str], found: dict[str, str | None]
) -> dict[str, str | None]:
    """Cache `found` (photo rel -> clip rel or None) against `sigs` (the signature each photo
    was read at). A clip the catalogue has no present video row for answers None and is not
    cached, so a later scan can pair it. Returns what each photo now answers."""
    wanted = {c for c in found.values() if c}
    present = set(
        db.scalars(
            select(ObsEntry.rel_path).where(
                ObsEntry.root_id == root_id,
                ObsEntry.kind == "video",
                ObsEntry.missing.is_(False),
                ObsEntry.rel_path.in_(wanted),
            )
        )
    )
    result: dict[str, str | None] = {}
    touched: set[str] = set()
    for rel, clip in found.items():
        row = db.get(ObsEntry, (root_id, rel))
        if row is None or row.kind != "image":
            result[rel] = None
        elif clip is not None and clip not in present:
            result[rel] = None
        else:
            if row.live_clip != clip:
                touched.update(c for c in (row.live_clip, clip) if c)
            row.live_clip, row.live_sig = clip, sigs[rel]
            result[rel] = clip
    db.flush()
    for clip in touched:
        _relink(db, root_id, clip)
    db.commit()
    return result


def pair_requested(db: Session, root: int | None, rels: list[str]) -> dict[str, str | None]:
    """The clip of each requested photo (a key from `normalize_rel`), pairing the ones whose
    cache is missing or stale. Anything that is not a present catalogued image answers None.
    Closes `db` before reading files."""
    out: dict[str, str | None] = dict.fromkeys(rels)
    obs_root = find_root(db, root)
    if obs_root is None or not rels:
        return out
    root_id, root_path = obs_root.id, obs_root.path
    rows = db.scalars(
        select(ObsEntry).where(
            ObsEntry.root_id == root_id,
            ObsEntry.kind == "image",
            ObsEntry.missing.is_(False),
            ObsEntry.rel_path.in_(rels),
        )
    ).all()
    cached = {r.live_clip for r in rows if r.live_clip}
    present = set(
        db.scalars(
            select(ObsEntry.rel_path).where(
                ObsEntry.root_id == root_id,
                ObsEntry.missing.is_(False),
                ObsEntry.rel_path.in_(cached),
            )
        )
    )
    todo: list[Photo] = []
    for r in rows:
        sig = signature(r.size, r.mtime)
        if r.live_sig == sig and (r.live_clip is None or r.live_clip in present):
            out[r.rel_path] = r.live_clip
        else:
            todo.append(Photo(r.rel_path, r.disk_rel or r.rel_path, sig))
    db.close()  # nothing is held while exiftool runs
    if todo:
        found = find_pairs(root_path, todo)
        out.update(store(db, root_id, {p.rel: p.sig for p in todo}, found))
    return out


def refresh_root(db: Session, root_id: int, should_cancel: Callable[[], bool]) -> int:
    """After a scan: pair the photos that are new, changed or whose clip went missing, and
    re-list the clips whose photo is gone. Only a photo with a same-stem `.mov` beside it is
    read (the rest are marked checked, no clip). Returns how many photos were read."""
    root = db.get(ObsRoot, root_id)
    if root is None:
        return 0
    root_path = root.path

    owner = aliased(ObsEntry)
    orphaned = db.scalars(
        select(ObsEntry.rel_path)
        .outerjoin(
            owner,
            (owner.root_id == ObsEntry.root_id) & (owner.rel_path == ObsEntry.live_of),
        )
        .where(
            ObsEntry.root_id == root_id,
            ObsEntry.live_of.is_not(None),
            (owner.rel_path.is_(None)) | owner.missing.is_(True),
        )
    ).all()
    for clip in orphaned:
        _relink(db, root_id, clip)

    stems = {
        (folder, os.path.splitext(name)[0].lower())
        for folder, name in db.execute(
            select(ObsEntry.folder, ObsEntry.name).where(
                ObsEntry.root_id == root_id,
                ObsEntry.kind == "video",
                ObsEntry.missing.is_(False),
                ObsEntry.name_key.like("%.mov"),
            )
        )
    }
    referenced = set(
        db.scalars(
            select(ObsEntry.live_clip)
            .where(ObsEntry.root_id == root_id, ObsEntry.live_clip.is_not(None))
            .distinct()
        )
    )
    present: set[str] = set()
    ref_list = sorted(referenced)
    for start in range(0, len(ref_list), 500):
        present.update(
            db.scalars(
                select(ObsEntry.rel_path).where(
                    ObsEntry.root_id == root_id,
                    ObsEntry.kind == "video",
                    ObsEntry.missing.is_(False),
                    ObsEntry.rel_path.in_(ref_list[start : start + 500]),
                )
            )
        )
    gone = referenced - present  # a clip that was deleted (or flagged missing before)
    unpaired: dict[str, str] = {}
    todo: list[Photo] = []
    for rel, folder, name, size, mtime, disk_rel, clip, cached_sig in db.execute(
        select(
            ObsEntry.rel_path,
            ObsEntry.folder,
            ObsEntry.name,
            ObsEntry.size,
            ObsEntry.mtime,
            ObsEntry.disk_rel,
            ObsEntry.live_clip,
            ObsEntry.live_sig,
        ).where(ObsEntry.root_id == root_id, ObsEntry.kind == "image", ObsEntry.missing.is_(False))
    ):
        sig = signature(size, mtime)
        candidate = (folder, os.path.splitext(name)[0].lower()) in stems
        fresh = cached_sig == sig and (clip not in gone)
        if fresh and (clip is not None or not candidate):
            continue  # a known answer; a photo with a candidate and no clip is read again
        if candidate:
            todo.append(Photo(rel, disk_rel or rel, sig))
        else:
            unpaired[rel] = sig
    db.commit()  # end the read transaction before any file is touched

    if unpaired:
        store(db, root_id, unpaired, dict.fromkeys(unpaired))
    read = 0
    for start in range(0, len(todo), CHUNK):
        if should_cancel():
            break
        chunk = todo[start : start + CHUNK]
        store(db, root_id, {p.rel: p.sig for p in chunk}, find_pairs(root_path, chunk))
        read += len(chunk)
    return read
