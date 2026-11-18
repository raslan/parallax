"""HEIC/HEIF/AVIF support for Pillow.

Importing this module teaches Pillow to open HEIC and HEIF (via pillow-heif).
AVIF needs nothing: Pillow 13 reads it natively. Every module that opens a user's
image imports this one, so a new `Image.open` call site is covered by importing it.
"""

import os

from pillow_heif import register_heif_opener

register_heif_opener()

HEIF_EXTENSIONS: frozenset[str] = frozenset({".heic", ".heif"})
AVIF_EXTENSION = ".avif"


def is_heif(path: str) -> bool:
    return os.path.splitext(path)[1].lower() in HEIF_EXTENSIONS
