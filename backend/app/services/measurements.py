from typing import Any

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models.audio_file import AudioFile
from app.models.file import File
from app.models.image import ImageDetection, ImageFile
from app.services import thumbs
from app.services.scope import Scope, in_scope

# kind -> measurement -> the columns that hold it. These are the names the catalogue calls `has`.
COLUMNS: dict[str, dict[str, dict[str, Any]]] = {
    "video": {
        "byte_hash": {"byte_hash": None},
        "phash": {"phash": None, "phash_frames": None, "phash_scanned_at": None},
        "phash_frames": {"phash_frames": None},
        "fingerprint": {"shared_audio": None},
        "estimators": {"qp_mean": None, "packet_share": None, "estimator_version": None},
        "thumbnails": {},  # files on disk, not columns: see `clear_measurement`
    },
    "image": {
        "phash": {"phash": None},
        "detections": {"content_scanned_at": None},
        "thumbnails": {},
    },
    "audio": {"fingerprint": {"shared_audio": None}},
}
_MODEL = {"video": File, "image": ImageFile, "audio": AudioFile}


def is_known(kind: str, name: str) -> bool:
    return name in COLUMNS.get(kind, {})


def clear_measurement(
    db: Session, kind: str, library_id: int, name: str, scope: Scope | None
) -> int:
    """Forget one measurement for the files of a library inside a folder scope; returns how many
    files were in scope. The files themselves are untouched."""
    model = _MODEL[kind]
    ids = [
        row.id
        for row in db.query(model.id, model.path).filter(model.library_id == library_id)
        if in_scope(row.path, scope)
    ]
    for start in range(0, len(ids), 500):
        chunk = ids[start : start + 500]
        if name == "thumbnails":
            for file_id in chunk:
                thumbs.drop("image" if kind == "image" else "video", file_id)
            continue
        if kind == "image" and name == "detections":
            db.query(ImageDetection).filter(ImageDetection.image_id.in_(chunk)).delete(
                synchronize_session=False
            )
        db.execute(update(model).where(model.id.in_(chunk)).values(**COLUMNS[kind][name]))
    db.commit()
    return len(ids)
