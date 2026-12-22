"""The map of what moved on disk. Imports nothing of the app, so any renaming code can use it."""

import os
import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass, field
from functools import cached_property

Segments = tuple[str, ...]


def _as_spelled(path: str) -> Segments:
    return tuple(path.rstrip("/").split("/"))


def _nfc(path: str) -> Segments:
    return _as_spelled(unicodedata.normalize("NFC", path))


def _match(
    path: str, wanted: Segments, files: Mapping[Segments, str], dirs: Mapping[Segments, str]
) -> str | None:
    if exact := files.get(wanted):
        return exact
    for depth in range(len(wanted), 0, -1):
        if new := dirs.get(wanted[:depth]):
            tail = path.split("/")[depth:]
            return "/".join([new.rstrip("/"), *tail]) if tail else new
    return None


@dataclass(frozen=True)
class PathMap:
    """Overlapping maps (a new key that is also an old key) are unsupported: merges refuse them."""

    dirs: Mapping[str, str] = field(default_factory=dict)  # old abs dir -> new: moves the subtree
    files: Mapping[str, str] = field(default_factory=dict)  # old abs file -> new: wins over dirs
    # old abs dir a merge removes -> new: moves folder-valued data only, never a file row or key
    folders: Mapping[str, str] = field(default_factory=dict)
    fresh: frozenset[str] = frozenset()  # new dirs a merge creates: nothing there is worth keeping

    @cached_property
    def for_folders(self) -> "PathMap":
        """The map to use on a value that names a directory."""
        return PathMap(dirs={**self.folders, **self.dirs}, files=self.files)

    @cached_property
    def _spelled(self) -> tuple[dict[Segments, str], dict[Segments, str]]:
        return (
            {_as_spelled(old): new for old, new in self.files.items()},
            {_as_spelled(old): new for old, new in self.dirs.items()},
        )

    @cached_property
    def _folded(self) -> tuple[dict[Segments, str], dict[Segments, str]]:
        return (
            {_nfc(old): new for old, new in self.files.items()},
            {_nfc(old): new for old, new in self.dirs.items()},
        )

    def apply(self, path: str) -> str | None:
        """Where `path` is now, or None when unaffected. Below a moved folder, `path` keeps its
        own spelling."""
        if new := _match(path, _as_spelled(path), *self._spelled):
            return new
        new = _match(path, _nfc(path), *self._folded)
        # A file under its own spelling is a look-alike of the moved one, not the moved one.
        return new if new and not os.path.lexists(path) else None

    def inverted(self) -> "PathMap":
        """The undo. Exact only for a map built as `repath_main` requires, keys as on disk."""
        return PathMap(
            dirs={new: old for old, new in self.dirs.items()},
            files={new: old for old, new in self.files.items()},
            folders={new: old for old, new in self.folders.items()},
            fresh=frozenset(self.folders),
        )
