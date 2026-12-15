"""The one key form for Observatory paths: relative to the library folder, NFC, "/" separated."""

import unicodedata

MAX_REL_LENGTH = 4096


class InvalidRelPath(ValueError):
    """A relative path that is not a clean POSIX path under the root (routes map it to 400)."""


def normalize_rel(path: str) -> str:
    """The one key form: NFC, "/" separators trimmed at both ends, "" for the root.

    Raises InvalidRelPath for a "." or ".." segment, an empty middle segment (`a//b`), a
    backslash, a control character (below 0x20, NUL included) or more than 4096 characters,
    so a key can never point outside the root or be written two ways.
    """
    rel = unicodedata.normalize("NFC", path).strip("/")
    if len(rel) > MAX_REL_LENGTH:
        raise InvalidRelPath("relative path is too long")
    if "\\" in rel or any(ord(c) < 0x20 for c in rel):
        raise InvalidRelPath("relative path has a backslash or control character")
    if rel and any(seg in ("", ".", "..") for seg in rel.split("/")):
        raise InvalidRelPath("relative path has an empty, '.' or '..' segment")
    return rel
