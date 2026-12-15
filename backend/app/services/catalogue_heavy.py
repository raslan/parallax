import json
from collections import defaultdict

from sqlalchemy.orm import Session

from app.models.file import File
from app.models.image import ImageDetection, ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.services.scope import in_scope, resolve_scope

# Per-file values too big or too page-specific for the slim catalogue row. Audio gets its
# own in its stop.
HEAVY_FIELDS: dict[str, frozenset[str]] = {
    "video": frozenset({"audio_tracks", "phash", "phash_frames", "byte_hash", "shared_audio"}),
    "image": frozenset({"phash", "detections"}),
    "audio": frozenset(),
}

_SOURCES = {
    "video": (Library, File, ()),
    "image": (ImageLibrary, ImageFile, (ImageFile.status != ImageStatus.QUARANTINED,)),
}


def _value(field: str, raw):
    if raw is None:
        return None
    if field == "audio_tracks":
        try:
            return json.loads(raw)
        except ValueError:
            return None
    # A signed 64-bit pHash loses precision as a JSON number, so it goes out as a string.
    return str(raw) if field == "phash" else raw


def heavy_rows(
    db: Session,
    folder: LibraryFolder,
    kind: str,
    fields: list[str],
    sub_folder: str | None = None,
    recurse: bool | None = None,
) -> list[dict]:
    """`{id, <field>...}` per file in scope; fields a file has no value for are left out.

    Fields must come from `HEAVY_FIELDS`. Raises ValueError for a folder outside the library.
    """
    rows: list[dict] = []
    if kind not in _SOURCES:
        return rows
    library, model, conditions = _SOURCES[kind]
    stored = [f for f in fields if f != "detections"]
    for lib in db.query(library).filter(library.folder_id == folder.id):
        scope = resolve_scope(lib.path, sub_folder, recurse)
        found = _detections(db, lib.id) if "detections" in fields else {}
        columns = [getattr(model, f) for f in stored]
        for f in db.query(model.id, model.path, *columns).filter(
            model.library_id == lib.id, *conditions
        ):
            if not in_scope(f.path, scope):
                continue
            row = {"id": f.id}
            for name in stored:
                value = _value(name, getattr(f, name))
                if value is not None:
                    row[name] = value
            if f.id in found:
                row["detections"] = found[f.id]
            rows.append(row)
    return rows


def _detections(db: Session, library_id: int) -> dict[int, list[dict]]:
    found: dict[int, list[dict]] = defaultdict(list)
    query = (
        db.query(ImageDetection.image_id, ImageDetection.label, ImageDetection.confidence)
        .join(ImageFile, ImageFile.id == ImageDetection.image_id)
        .filter(ImageFile.library_id == library_id)
        .order_by(ImageDetection.id)
    )
    for r in query:
        found[r.image_id].append({"label": r.label, "confidence": r.confidence})
    return found
