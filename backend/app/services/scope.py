import os
import unicodedata

Scope = tuple[str, bool]


def _nfc(path: str) -> str:
    # The catalogue (and so the page) names folders NFC, while a file's stored path keeps the
    # bytes the disk gave it (macOS copies are often NFD).
    return unicodedata.normalize("NFC", path)


def resolve_scope(root: str, folder: str | None, recurse: bool | None) -> Scope | None:
    """A folder under a library root as (absolute directory, recurse); None is the whole library.

    The directory is NFC, so compare it with `in_scope`, never with raw paths.
    Raises ValueError when `folder` is absolute or leaves the root.
    """
    if folder is None:
        return None
    base = os.path.normpath(_nfc(root))
    target = os.path.normpath(os.path.join(base, _nfc(folder)))
    if os.path.isabs(folder) or os.path.commonpath([base, target]) != base:
        raise ValueError("Folder is outside the library")
    return target, True if recurse is None else recurse


def in_scope(path: str, scope: Scope | None) -> bool:
    if scope is None:
        return True
    directory, recurse = scope
    path = _nfc(path)
    if recurse:
        return path.startswith(directory.rstrip(os.sep) + os.sep)
    return os.path.dirname(path) == directory
