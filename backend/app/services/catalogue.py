import os
import unicodedata
from datetime import datetime

from sqlalchemy.orm import Session

from app.models.audio_file import AudioFile
from app.models.audio_library import AudioLibrary
from app.models.file import File
from app.models.image import ImageFile, ImageStatus
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.services import image_scanner, scanner

_LIBRARIES = {"video": Library, "image": ImageLibrary, "audio": AudioLibrary}


def _rel_path(path: str, root: str) -> str:
    prefix = root.rstrip(os.sep) + os.sep
    return path[len(prefix) :] if path.startswith(prefix) else path


def _nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text)


def _disk_rel_path(path: str, root: str) -> str | None:
    rel = _rel_path(path, root)
    return rel if rel != _nfc(rel) else None


def _thumbs(directory: str) -> set[str]:
    try:
        return set(os.listdir(directory))
    except OSError:
        return set()


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _flags(**measured: bool) -> dict:
    return {
        "has": [name for name, ok in measured.items() if ok],
        "missing": [name for name, ok in measured.items() if not ok],
    }


def _slim(row: dict) -> dict:
    return {k: v for k, v in row.items() if v is not None}


def _base(kind: str, lib, f, thumbs: set[str]) -> dict:
    return {
        "id": f.id,
        "kind": kind,
        "library_id": lib.id,
        "rel_path": _nfc(_rel_path(f.path, lib.path)),
        # Only when the disk's spelling differs from the NFC one, so the real path can be rebuilt.
        "disk_rel_path": _disk_rel_path(f.path, lib.path),
        "name": f.filename,
        "size": f.size,
        "mtime": f.file_mtime,
        "added_at": _iso(f.created_at),
        "taken_at": None,
        "width": None,
        "height": None,
        "duration": None,
        "orientation": None,
        "live_clip": None,
        "codec": None,
        "has_thumbnail": f"{f.id}.jpg" in thumbs,
    }


def _video_rows(db: Session, lib: Library) -> list[dict]:
    thumbs = _thumbs(scanner.THUMBNAILS_DIR)
    rows = []
    for f in db.query(
        File.id,
        File.path,
        File.filename,
        File.size,
        File.file_mtime,
        File.created_at,
        File.file_date,
        File.file_width,
        File.file_height,
        File.duration,
        File.codec_name,
        File.video_bitrate,
        File.file_fps,
        File.status,
        File.scanned_at.isnot(None).label("scanned"),
        File.byte_hash.isnot(None).label("byte_hash"),
        File.phash.isnot(None).label("phash"),
        File.phash_frames.isnot(None).label("phash_frames"),
        File.shared_audio.isnot(None).label("fingerprint"),
    ).filter(File.library_id == lib.id):
        row = _base("video", lib, f, thumbs)
        row.update(
            taken_at=f.file_date,
            width=f.file_width,
            height=f.file_height,
            duration=f.duration,
            codec=f.codec_name,
            bitrate=f.video_bitrate,
            fps=f.file_fps,
            status=f.status,
            scanned=f.scanned,
            **_flags(
                byte_hash=f.byte_hash,
                phash=f.phash,
                phash_frames=f.phash_frames,
                fingerprint=f.fingerprint,
            ),
        )
        rows.append(_slim(row))
    return rows


def _image_rows(db: Session, lib: ImageLibrary) -> list[dict]:
    thumbs = _thumbs(image_scanner.THUMBNAIL_DIR)
    rows = []
    for f in db.query(
        ImageFile.id,
        ImageFile.path,
        ImageFile.filename,
        ImageFile.size,
        ImageFile.file_mtime,
        ImageFile.created_at,
        ImageFile.exif_date,
        ImageFile.width,
        ImageFile.height,
        ImageFile.extension,
        ImageFile.orientation,
        ImageFile.live_clip,
        ImageFile.status,
        ImageFile.scanned_at.isnot(None).label("scanned"),
        ImageFile.scan_error.isnot(None).label("scan_error"),
        ImageFile.exif_camera,
        ImageFile.phash.isnot(None).label("phash"),
        ImageFile.content_scanned_at.isnot(None).label("detections"),
    ).filter(ImageFile.library_id == lib.id, ImageFile.status != ImageStatus.QUARANTINED):
        row = _base("image", lib, f, thumbs)
        # EXIF 5-8 turn the picture a quarter turn, so the shown size swaps the stored one.
        turned = f.orientation in (5, 6, 7, 8)
        row.update(
            taken_at=f.exif_date,
            width=f.height if turned else f.width,
            height=f.width if turned else f.height,
            orientation=f.orientation,
            live_clip=_nfc(_rel_path(f.live_clip, lib.path)) if f.live_clip else None,
            codec=f.extension,
            status=f.status,
            scanned=f.scanned,
            scan_error=True if f.scan_error else None,
            camera=f.exif_camera,
            **_flags(phash=f.phash, detections=f.detections),
        )
        rows.append(_slim(row))
    return rows


def _audio_rows(db: Session, lib: AudioLibrary) -> list[dict]:
    rows = []
    for f in db.query(
        AudioFile.id,
        AudioFile.path,
        AudioFile.filename,
        AudioFile.size,
        AudioFile.file_mtime,
        AudioFile.created_at,
        AudioFile.file_date,
        AudioFile.duration,
        AudioFile.codec_name,
        AudioFile.shared_audio.isnot(None).label("fingerprint"),
    ).filter(AudioFile.library_id == lib.id):
        row = _base("audio", lib, f, set())
        row.update(
            taken_at=f.file_date,
            duration=f.duration,
            codec=f.codec_name,
            **_flags(fingerprint=f.fingerprint),
        )
        rows.append(_slim(row))
    return rows


_BUILDERS = {"video": _video_rows, "image": _image_rows, "audio": _audio_rows}


def rows_for(db: Session, folder: LibraryFolder, kind: str | None = None) -> list[dict]:
    """Slim catalogue rows for one kind of a folder (all kinds when `kind` is None).

    Null fields are left out. `has` and `missing` together list only the measurements the kind
    has, so a kind without one is never counted as missing it.
    """
    rows: list[dict] = []
    for k, model in _LIBRARIES.items():
        if kind not in (None, k):
            continue
        for lib in db.query(model).filter(model.folder_id == folder.id):
            rows.extend(_BUILDERS[k](db, lib))
    return rows
