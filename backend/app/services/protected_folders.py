import os

from sqlalchemy.orm import Session

from app.config import DATA_DIR, SCRATCH_DIR
from app.models.audio_library import AudioLibrary
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.services.common import mount_points

_CODE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP_FOLDERS = (DATA_DIR, SCRATCH_DIR, _CODE, os.path.join(os.path.dirname(_CODE), "static"))


class ProtectedFolder(Exception):
    """A folder that must not be renamed or restructured. The message is user-facing."""


def _spellings(path: str) -> set[str]:
    return {os.path.abspath(path), os.path.realpath(path)}


def _holds(folders: set[str], paths: set[str]) -> bool:
    """Whether one of `paths` is one of `folders` or lies inside it."""
    return any(p == f or p.startswith(f.rstrip("/") + "/") for f in folders for p in paths)


def _library_reason(db: Session, folder: set[str]) -> str | None:
    for kind, model in (("video", Library), ("image", ImageLibrary), ("audio", AudioLibrary)):
        for name, path in db.query(model.name, model.path):
            library = _spellings(path)
            if not library & folder:
                if _holds(folder, library):
                    return f"contains the library “{name}”"
            elif model is not Library:  # a rename carries only a video library's path along
                return f"is the {kind} library “{name}”"
    return None


def _reason(db: Session, path: str) -> str | None:
    folder = _spellings(path)
    if "/" in folder:
        return "is the top of the filesystem"
    mounts = set(mount_points())
    if mounts & folder:
        return "is a mounted drive or folder"
    if _holds(folder, mounts):
        return "has a mounted drive or folder inside it"
    for own in map(_spellings, APP_FOLDERS):
        if _holds(folder, own) or _holds(own, folder):
            return "holds Parallax's own files"
    return _library_reason(db, folder)


def check_renamable(db: Session, path: str) -> None:
    if reason := _reason(db, path):
        raise ProtectedFolder(
            f"Identify cannot rename “{path}” because it {reason}, "
            "so choose the show's or movie's own folder instead."
        )
