"""Observatory's cache folders: one thumbnail folder and one MP3-copy folder per library, named by
the library's id under the two base folders (`observatory_files.THUMB_DIR` / `AUDIO_DIR`).

Nothing here is kept for a removed library: its folders are deleted with it. Cache files from
before the per-library layout sit directly in the base folders and are swept at start-up.
"""

import contextlib
import os
import shutil

from app.services import observatory_files as files
from app.services import playback_copy


def thumb_dir(root_id: int) -> str:
    return os.path.join(files.THUMB_DIR, f"lib{root_id}")


def audio_dir(root_id: int) -> str:
    return os.path.join(files.AUDIO_DIR, f"lib{root_id}")


def _count_files(folder: str) -> int:
    return sum(len(names) for _, _, names in os.walk(folder))


def _remove_folder(folder: str) -> int:
    """Delete a folder tree, ignoring files that vanish meanwhile. Returns the files it held."""
    counted = _count_files(folder)
    shutil.rmtree(folder, ignore_errors=True)
    return counted


def remove_library_cache(root_id: int) -> None:
    for folder in (thumb_dir(root_id), audio_dir(root_id)):
        _remove_folder(folder)
    playback_copy.clear()  # its copies are not told apart by library; the rest are made again


def _stray_dir(name: str, active: set[int]) -> bool:
    """An old numbered folder (from before folders were shared) or one of a library that is gone."""
    if name.isdecimal():
        return True
    return name.startswith("lib") and name[3:].isdecimal() and int(name[3:]) not in active


def sweep_strays(active_root_ids: set[int]) -> int:
    """Delete cache-named files directly in the old flat base folders and every per-library
    folder whose id is not active. Returns the number of files removed; never raises."""
    removed = 0
    for base, pattern in ((files.THUMB_DIR, files.THUMB_NAME), (files.AUDIO_DIR, files.AUDIO_NAME)):
        try:
            entries = list(os.scandir(base))
        except OSError:
            continue
        for entry in entries:
            with contextlib.suppress(OSError):
                if entry.is_symlink():
                    continue
                if entry.is_file():
                    if pattern.fullmatch(entry.name):
                        os.remove(entry.path)
                        removed += 1
                elif entry.is_dir() and _stray_dir(entry.name, active_root_ids):
                    removed += _remove_folder(entry.path)
    return removed


def clear_all() -> int:
    """Delete every library's cache folders (and any old flat cache files). Returns the number
    of files removed."""
    return sweep_strays(set())
