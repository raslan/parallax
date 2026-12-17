import os

from app.models.settings import get_setting, set_setting
from app.services.renamer import safe_name

BASE_DIR_KEY = "shows_base_dir"
DEFAULT_BASE_DIR = "/shows"


def get_base_dir(db) -> str:
    return get_setting(db, BASE_DIR_KEY, "") or DEFAULT_BASE_DIR


def set_base_dir(db, path: str) -> None:
    set_setting(db, BASE_DIR_KEY, path)


def download_options(show) -> dict:
    """The options each of a show's downloads carries."""
    return {
        "quality": "best",
        "codec": "auto",
        "download_subs": False,
        "sub_langs": "en",
        "impersonate": None,
        "embed_metadata": True,
        "embed_chapters": True,
    }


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
