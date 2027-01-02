import json
import os

from app.models.settings import get_setting, set_setting
from app.models.show import Show
from app.services.renamer import safe_name
from app.show_schemas import ShowDownloadOptions

BASE_DIR_KEY = "shows_base_dir"
DEFAULT_BASE_DIR = "/media/shows"
TAKEN = "Another show already uses this folder or one beside it"


def get_base_dir(db) -> str:
    return get_setting(db, BASE_DIR_KEY, "") or DEFAULT_BASE_DIR


def set_base_dir(db, path: str) -> None:
    set_setting(db, BASE_DIR_KEY, path)


def folders_overlap(one: str, other: str) -> bool:
    """Whether two show folders are equal or one holds the other, whatever the case."""
    a, b = (path.lower().rstrip("/") + "/" for path in (one, other))
    return a.startswith(b) or b.startswith(a)


def folder_taken(db, folder: str, *, skip: int | None = None) -> bool:
    """Whether another show's folder is, holds or is inside this one."""
    return any(
        show_id != skip and folders_overlap(folder, other)
        for show_id, other in db.query(Show.id, Show.folder)
    )


def download_options(show) -> dict:
    """The options each of a show's downloads carries."""
    return ShowDownloadOptions.model_validate(json.loads(show.options or "{}")).model_dump()


def safe_show_name(name: str) -> str:
    cleaned = safe_name(name).lstrip(". ")
    if not cleaned:
        raise ValueError("The show name has no usable characters")
    return cleaned


def full_path(path: str) -> str:
    path = path.strip()
    if not os.path.isabs(path):
        raise ValueError("The folder must be a full path")
    return os.path.normpath(path)


def folder_in(base: str, name: str) -> str:
    """A show's own folder inside a base folder."""
    return os.path.join(full_path(base), safe_show_name(name))


def resolve_folder(db, name: str, override: str | None, base: str | None = None) -> str:
    """The folder a new show is frozen to: its own override, or its name in the base folder
    given, else in the one from the settings."""
    if override and override.strip():
        return full_path(override)
    return folder_in(base or get_base_dir(db), name)
