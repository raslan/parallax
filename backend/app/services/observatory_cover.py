"""Folder covers and their dominant colour.

`dominant_color` reads a thumbnail with Pillow only and answers a `#rrggbb` that tints the folder's
card and hero glow. The rule: shrink the image (about 64 px), reduce it to 8 colours by median
cut, then take the most populated colour that is vivid (saturation at least 0.35, brightness
between 0.15 and 0.95) provided it covers at least 12% of the pixels; otherwise the most populated
colour of all, so a near-greyscale picture gives its average grey. An image that cannot be read
(corrupt, empty, truncated, a decompression bomb) gives None; nothing here raises.

A folder's cover is the one the user picked, else its first image (by name key), else its first
video, among its OWN listed entries (never a missing file or a paired Live Photo clip). The user's
pick stores its colour in `obs_folder_cover`; the automatic cover's colour is derived data in
`obs_folder_color`, rebuildable, recomputed when the cover entry's size or mtime changes, and
filled by the scan (`fill_colors`, bounded) or lazily for the one folder a request opens. No
database session is held while an image is decoded.
"""

import colorsys
from dataclasses import dataclass

from PIL import Image
from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.observatory import ObsEntry, ObsFolderColor, ObsFolderCover
from app.services import observatory_files as files
from app.services.observatory_live import signature
from app.services.observatory_roots import CatalogueError
from app.services.sandbox_common import InvalidPath

THUMB_SIZE = 240
SAMPLE = 64
PALETTE = 8
MIN_SHARE = 0.12  # a vivid colour must cover this much of the picture to beat a duller one
MIN_SATURATION = 0.35
MIN_VALUE, MAX_VALUE = 0.15, 0.95
SCAN_BUDGET = 50  # folders coloured per scan
_CHUNK = 500


def dominant_color(thumbnail_path: str) -> str | None:
    """`#rrggbb` for the picture's dominant colour, or None when it cannot be read. See the module
    docstring for the rule. Deterministic."""
    try:
        with Image.open(thumbnail_path) as im:
            cap = Image.MAX_IMAGE_PIXELS  # None means Pillow's check is off: no limit
            if cap is not None and im.width * im.height > cap:
                return None
            if im.format == "JPEG":
                im.draft("RGB", (SAMPLE * 2, SAMPLE * 2))
            img = im.convert("RGB")
        img.thumbnail((SAMPLE, SAMPLE), Image.BILINEAR)
        quant = img.quantize(colors=PALETTE, method=Image.Quantize.MEDIANCUT)
        palette = quant.getpalette() or []
        counts = sorted(quant.getcolors() or [], key=lambda c: (-c[0], c[1]))
        total = sum(n for n, _ in counts)
        if not total:
            return None
        picked = counts[0][1]
        for n, idx in counts:
            r, g, b = palette[idx * 3 : idx * 3 + 3]
            _, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if n / total >= MIN_SHARE and s >= MIN_SATURATION and MIN_VALUE <= v <= MAX_VALUE:
                picked = idx
                break
        r, g, b = palette[picked * 3 : picked * 3 + 3]
        return f"#{r:02x}{g:02x}{b:02x}"
    except Exception:  # noqa: BLE001 - any unreadable image is simply "no colour"
        return None


def entry_color(db: Session, root_id: int, rel: str) -> str | None:
    """The colour of one catalogued photo or video, from its 240 px thumbnail (a video's poster
    frame), through the same cache `/thumbnail` uses. Closes `db` before decoding; None when the
    file is gone or unreadable. Blocking."""
    try:
        served = files.resolve(db, root_id, rel)
        made = files.thumbnail_file(served, THUMB_SIZE)
    except (CatalogueError, InvalidPath, OSError):
        return None
    return None if made is None else dominant_color(made[0])


@dataclass(frozen=True)
class Auto:
    """A folder's automatic cover entry, and its cached colour when one is valid."""

    rel: str
    sig: str
    cached: bool = False
    color: str | None = None


def _first_entries(db: Session, root_id: int, folders: list[str] | None) -> dict[str, Auto]:
    rank = case((ObsEntry.kind == "image", 0), else_=1)
    rn = (
        func.row_number()
        .over(partition_by=ObsEntry.folder, order_by=(rank, ObsEntry.name_key, ObsEntry.rel_path))
        .label("rn")
    )
    stmt = select(ObsEntry.folder, ObsEntry.rel_path, ObsEntry.size, ObsEntry.mtime, rn).where(
        ObsEntry.root_id == root_id,
        ObsEntry.kind.in_(("image", "video")),
        ObsEntry.missing.is_(False),
        ObsEntry.live_of.is_(None),
    )
    out: dict[str, Auto] = {}
    chunks = (
        [None]
        if folders is None
        else [folders[i : i + _CHUNK] for i in range(0, len(folders), _CHUNK)]
    )
    for chunk in chunks:
        sub = (stmt if chunk is None else stmt.where(ObsEntry.folder.in_(chunk))).subquery()
        for folder, rel, size, mtime, _ in db.execute(select(sub).where(sub.c.rn == 1)):
            out[folder] = Auto(rel, signature(size, mtime))
    return out


def auto_covers(db: Session, root_id: int, folders: list[str]) -> dict[str, Auto]:
    """The automatic cover of each given folder that has one, with its cached colour when valid
    (same cover entry, same size and mtime). One or two queries however many folders."""
    found = _first_entries(db, root_id, folders)
    if not found:
        return {}
    cached: dict[str, ObsFolderColor] = {}
    for i in range(0, len(found), _CHUNK):
        names = list(found)[i : i + _CHUNK]
        cached.update(
            {
                c.folder: c
                for c in db.scalars(
                    select(ObsFolderColor).where(
                        ObsFolderColor.root_id == root_id, ObsFolderColor.folder.in_(names)
                    )
                )
            }
        )
    out = {}
    for folder, a in found.items():
        row = cached.get(folder)
        if row is not None and row.cover_rel_path == a.rel and row.src_sig == a.sig:
            a = Auto(a.rel, a.sig, True, row.color)
        out[folder] = a
    return out


def fill(db: Session, root_id: int, folder: str, auto: Auto) -> str | None:
    """Compute and cache one folder's automatic colour (one decode); returns it. A failure to
    store (a concurrent fill, a removed root) is ignored: the next request tries again."""
    color = entry_color(db, root_id, auto.rel)
    try:
        row = db.get(ObsFolderColor, (root_id, folder))
        if row is None:
            db.add(
                ObsFolderColor(
                    root_id=root_id,
                    folder=folder,
                    cover_rel_path=auto.rel,
                    color=color,
                    src_sig=auto.sig,
                )
            )
        else:
            row.cover_rel_path, row.color, row.src_sig = auto.rel, color, auto.sig
        db.commit()
    except IntegrityError:
        db.rollback()
    return color


def fill_colors(db: Session, root_id: int, should_cancel, budget: int = SCAN_BUDGET) -> int:
    """After a scan: colour up to `budget` folders whose automatic cover has no valid cached
    colour (new, or its cover entry changed), skipping folders with a user-picked cover. Checks
    `should_cancel` before each folder; a bad image is cached as no colour and never stops the
    rest. Returns how many were computed. Blocking."""
    picked = set(
        db.scalars(
            select(ObsFolderCover.folder).where(
                ObsFolderCover.root_id == root_id, ObsFolderCover.cover_rel_path.is_not(None)
            )
        )
    )
    wanted = [f for f in sorted(_first_entries(db, root_id, None)) if f not in picked]
    todo = auto_covers(db, root_id, wanted)
    done = 0
    for folder in wanted:
        a = todo.get(folder)
        if a is None or a.cached:
            continue
        if done >= budget or should_cancel():
            break
        fill(db, root_id, folder, a)
        done += 1
    return done
