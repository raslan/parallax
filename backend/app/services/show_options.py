import json
import os

from app.models.settings import get_setting, set_setting
from app.services.renamer import safe_name
from app.show_schemas import ShowDownloadOptions

BASE_DIR_KEY = "shows_base_dir"
DEFAULT_BASE_DIR = "/media/shows"


def get_base_dir(db) -> str:
    return get_setting(db, BASE_DIR_KEY, "") or DEFAULT_BASE_DIR


def set_base_dir(db, path: str) -> None:
    set_setting(db, BASE_DIR_KEY, path)


def folders_overlap(one: str, other: str) -> bool:
    """Whether two show folders are equal or one holds the other, whatever the case."""
    a, b = (path.lower().rstrip("/") + "/" for path in (one, other))
    return a.startswith(b) or b.startswith(a)


def download_options(show) -> dict:
    """The options each of a show's downloads carries."""
    return ShowDownloadOptions.model_validate(json.loads(show.options or "{}")).model_dump()


def safe_show_name(name: str) -> str:
    cleaned = safe_name(name).lstrip(". ")
    if not cleaned:
        raise ValueError("The show name has no usable characters")
    return cleaned


def resolve_folder(db, name: str, override: str | None) -> str:
    """The folder a new show is frozen to: its own override, or the global base plus its name."""
    if override and override.strip():
        return override.strip()
    return os.path.join(get_base_dir(db), safe_show_name(name))
