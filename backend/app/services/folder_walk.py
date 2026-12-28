import os
from collections import deque
from collections.abc import Iterator
from time import monotonic

from app.services.common import is_folder_entry, is_ignored_dir, is_text_name

_BATCH = 500
_MAX_WAIT = 0.25
_VIRTUAL = frozenset({"/proc", "/sys", "/dev", "/run"})


def _subfolders(path: str, scanned_only: bool) -> list[tuple[str, bool]]:
    """Names of the folders in `path`, each with whether it is a link; none when unreadable."""
    found: list[tuple[str, bool]] = []
    try:
        with os.scandir(path) as entries:
            for e in entries:
                if e.name.startswith(".") or not is_text_name(e.name):
                    continue
                if scanned_only and is_ignored_dir(e.name):
                    continue
                if os.path.join(path, e.name) in _VIRTUAL or not is_folder_entry(e):
                    continue
                found.append((e.name, e.is_symlink()))
    except OSError:
        return sorted(found)
    return sorted(found)


def walk_folders(top: str, scanned_only: bool) -> Iterator[list[str]]:
    """Every folder below `top`, relative to it, shallow ones first, in batches. A linked folder
    is listed but not entered."""
    waiting = deque([""])
    batch: list[str] = []
    sent = monotonic()
    while waiting:
        rel = waiting.popleft()
        for name, linked in _subfolders(os.path.join(top, rel) if rel else top, scanned_only):
            path = f"{rel}/{name}" if rel else name
            batch.append(path)
            if not linked:
                waiting.append(path)
        # Yields even when empty: a closed connection is only noticed on a send.
        if len(batch) >= _BATCH or monotonic() - sent >= _MAX_WAIT:
            yield batch
            batch = []
            sent = monotonic()
    if batch:
        yield batch
