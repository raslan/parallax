"""A folder's cover colour: the dominant colour of a picture's thumbnail, `#rrggbb`.

Pillow only: shrink to 64 px, median cut to 8, take the most populated vivid colour (saturation
>= 0.35, value 0.15 to 0.95) if it covers >= 12%, else the most populated (greys give their grey).
A corrupt or bomb image gives None, never an error.
"""

import colorsys

from PIL import Image
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.observatory import ObsLibColor
from app.services import observatory_files as files
from app.services.observatory_library import CatalogueError
from app.services.sandbox_common import InvalidPath

THUMB_SIZE = 240
SAMPLE = 64
PALETTE = 8
MIN_SHARE = 0.12  # a vivid colour must cover this much of the picture to beat a duller one
MIN_SATURATION = 0.35
MIN_VALUE, MAX_VALUE = 0.15, 0.95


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
        img.thumbnail((SAMPLE, SAMPLE), Image.Resampling.BILINEAR)
        quant = img.quantize(colors=PALETTE, method=Image.Quantize.MEDIANCUT)
        palette: list[int] = quant.getpalette() or []
        found = [(int(n), int(idx)) for n, idx in quant.getcolors() or [] if isinstance(idx, int)]
        counts = sorted(found, key=lambda c: (-c[0], c[1]))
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
    except (OSError, ValueError, Image.DecompressionBombError):  # unreadable image: no colour
        return None


def entry_color(db: Session, library_id: int, rel: str) -> str | None:
    """The colour of one catalogued photo or video, from its 240 px thumbnail (a video's poster
    frame), through the same cache `/thumbnail` uses. Closes `db` before decoding; None when the
    file is gone or unreadable. Blocking."""
    try:
        served = files.resolve(db, library_id, rel)
        made = files.thumbnail_file(served, THUMB_SIZE)
    except (CatalogueError, InvalidPath, OSError):
        return None
    return None if made is None else dominant_color(made[0])


def auto_color(main: Session, obs: Session, library_id: int, folder: str, rel: str) -> str | None:
    """A folder's automatic-cover colour, cached until the cover file changes."""
    try:
        served = files.resolve(main, library_id, rel)
    except (CatalogueError, InvalidPath, OSError):
        return None
    sig = f"{served.size}:{served.mtime_ns}"
    row = obs.get(ObsLibColor, (library_id, folder))
    if row is not None and row.cover_rel_path == rel and row.src_sig == sig:
        return row.color
    color = entry_color(main, library_id, rel)
    try:
        if row is None:
            obs.add(
                ObsLibColor(
                    folder_id=library_id,
                    folder=folder,
                    cover_rel_path=rel,
                    color=color,
                    src_sig=sig,
                )
            )
        else:
            row.cover_rel_path, row.color, row.src_sig = rel, color, sig
        obs.commit()
    except IntegrityError:
        obs.rollback()  # a concurrent fill won; the next request reads it
    return color
