"""Server maintenance tasks run on demand: each one lists what it would remove, and removes only
what the user confirms. Nothing here runs by itself.

- Leftover download pieces: files an interrupted download left in a library folder.
- Kept backups no library covers: Originals records whose folder is no longer a library.
- Deprecated files: what a feature since replaced left in the data folder.
"""

import os
import re
import shutil
import subprocess
from dataclasses import dataclass
from typing import Literal

from sqlalchemy.orm import Session

from app.config import DATA_DIR, GALLERY_DL_DIR
from app.models.audio_library import AudioLibrary
from app.models.download import Download
from app.models.gallery_download import GalleryDownload
from app.models.image_library import ImageLibrary
from app.models.library import Library
from app.models.library_folder import LibraryFolder
from app.models.original import Backup
from app.services import originals
from app.services.common import is_ignored_dir
from app.services.gallery_leftovers import NOT_MEDIA, PARTIAL

# A partly written download is named for what it will become: `.part`, `.part-FragN`, `.ytdl`, or
# a `.temp.<ext>` file. A format piece a download never merged is `<name>.f<digits>.<ext>`.
_PARTIAL = re.compile(rf".+(?:{PARTIAL}|\.temp\.[A-Za-z0-9]+)")
# What yt-dlp writes a format piece as; a `.f2.txt` or `.f1.srt` is somebody's own file.
_PIECE_EXT = "webm|mp4|m4a|m4v|mkv|mov|opus|ogg|mp3|aac|flac|ts|3gp|weba"
_PIECE = re.compile(rf"(?P<stem>.+)\.f\d+\.(?:{_PIECE_EXT})", re.IGNORECASE)
_MODELS = {"video": Library, "image": ImageLibrary, "audio": AudioLibrary}

LeftoverKind = Literal["partial", "piece"]


@dataclass(frozen=True)
class Leftover:
    path: str
    size: int
    kind: LeftoverKind


def downloads_active(db: Session) -> bool:
    """Whether a download or gallery download is waiting or running: its unfinished files are
    not leftovers yet."""
    live = ("pending", "running")
    return any(
        db.query(model.id).filter(model.status.in_(live)).first() is not None
        for model in (Download, GalleryDownload)
    )


def library_roots(db: Session) -> list[str]:
    """The folders of every library that is added now."""
    return [f.path for f in db.query(LibraryFolder).filter(LibraryFolder.removed_at.is_(None))]


def _stream_types(path: str) -> set[str] | None:
    """The kinds of stream `path` holds (`video`, `audio`, ...), or None when it cannot be read."""
    try:
        result = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type",
                "-of",
                "csv=p=0",
                path,
            ],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode != 0:
        return None
    return {line.strip() for line in result.stdout.splitlines() if line.strip()}


def _is_unmerged_piece(directory: str, name: str, siblings: list[str]) -> bool:
    """A `<name>.f<id>.<ext>` file is a leftover piece only when no finished `<name>.<ext>` sits
    beside it and it holds a single kind of stream (a download's video or its audio, never both).
    A real file that merely has such a name has both, or has its finished twin next to it."""
    match = _PIECE.fullmatch(name)
    if match is None:
        return False
    stem = match["stem"] + "."
    for other in siblings:
        tail = other[len(stem) :]
        if other.startswith(stem) and re.fullmatch(r"[A-Za-z0-9]+", tail):
            if tail.lower() not in NOT_MEDIA and not _PIECE.fullmatch(other):
                return False  # the merged output exists
    streams = _stream_types(os.path.join(directory, name))
    if streams is None:
        return True  # cut short: it does not read as a file
    return len(streams & {"video", "audio"}) == 1


def classify(path: str) -> Leftover | None:
    """What `path` is as a leftover now, or None when it is not one (or is gone)."""
    directory, name = os.path.split(path)
    try:
        if os.path.islink(path) or not os.path.isfile(path):
            return None
        size = os.path.getsize(path)
        if _PARTIAL.fullmatch(name):
            return Leftover(path, size, "partial")
        if _is_unmerged_piece(directory, name, os.listdir(directory)):
            return Leftover(path, size, "piece")
    except OSError:
        return None
    return None


def find_leftovers(roots: list[str]) -> list[Leftover]:
    """Every leftover download file in the folders of `roots`, hidden folders and `_originals`
    left out like the scans leave them."""
    found: list[Leftover] = []
    seen: set[str] = set()
    for root in roots:
        for directory, dirs, files in os.walk(root):
            dirs[:] = [d for d in dirs if not is_ignored_dir(d)]
            real = os.path.realpath(directory)
            if real in seen:
                continue
            seen.add(real)
            for name in sorted(files):
                if not (_PARTIAL.fullmatch(name) or _PIECE.fullmatch(name)):
                    continue
                leftover = classify(os.path.join(directory, name))
                if leftover is not None:
                    found.append(leftover)
    return found


def _inside(root: str, path: str) -> bool:
    base = os.path.realpath(root).rstrip(os.sep) + os.sep
    return (os.path.realpath(os.path.dirname(path)) + os.sep).startswith(base)


def delete_leftovers(roots: list[str], paths: list[str]) -> tuple[list[str], list[dict]]:
    """Delete the listed files that are still leftovers inside a library folder. A path that is
    not one now (a client's guess, or a file that changed since the list) is refused."""
    deleted: list[str] = []
    failed: list[dict] = []
    for path in dict.fromkeys(paths):
        if not any(_inside(root, path) for root in roots):
            failed.append({"path": path, "error": "Not inside a library folder"})
        elif classify(path) is None:
            failed.append({"path": path, "error": "Not a leftover download file any more"})
        else:
            try:
                os.remove(path)
                deleted.append(path)
            except OSError as exc:
                failed.append({"path": path, "error": exc.strerror or str(exc)})
    return deleted, failed


@dataclass(frozen=True)
class Deprecated:
    """Something Parallax no longer uses. Add an entry here when a release replaces a thing
    that left files behind; only these paths can ever be removed."""

    id: str
    name: str
    reason: str
    path: str


DEPRECATED = (
    Deprecated(
        "yt-dlp-program",
        "yt-dlp program",
        "Replaced by the copy both download pages share.",
        os.path.join(DATA_DIR, "yt-dlp"),
    ),
    Deprecated("deno", "Deno", "Replaced by Node.js.", os.path.join(DATA_DIR, "deno")),
    Deprecated(
        "deno-cache",
        "Deno cache",
        "Scripts Deno cached. Replaced along with it.",
        os.path.join(GALLERY_DL_DIR, "cache", "deno"),
    ),
)


def _disk_size(path: str) -> int:
    if os.path.islink(path) or not os.path.isdir(path):
        return os.lstat(path).st_size
    return sum(
        os.lstat(os.path.join(directory, name)).st_size
        for directory, _, files in os.walk(path)
        for name in files
    )


def find_deprecated() -> list[tuple[Deprecated, int]]:
    """The deprecated items still on disk, each with its size in bytes."""
    return [(d, _disk_size(d.path)) for d in DEPRECATED if os.path.lexists(d.path)]


def delete_deprecated(ids: list[str]) -> tuple[list[str], list[dict]]:
    """Delete the chosen deprecated items. A client names an id, never a path."""
    known = {d.id: d for d in DEPRECATED}
    deleted: list[str] = []
    failed: list[dict] = []
    for item_id in dict.fromkeys(ids):
        item = known.get(item_id)
        if item is None:
            failed.append({"path": item_id, "error": "Not a deprecated item"})
            continue
        try:
            if os.path.isdir(item.path) and not os.path.islink(item.path):
                shutil.rmtree(item.path)
            elif os.path.lexists(item.path):
                os.remove(item.path)
            deleted.append(item_id)
        except OSError as exc:
            failed.append({"path": item.path, "error": exc.strerror or str(exc)})
    return deleted, failed


def _covered(db: Session, backup: Backup) -> bool:
    """Whether a library of the backup's kind covers the folder it came from."""
    model = _MODELS[backup.kind]
    return any(_inside(p, backup.original_path) for (p,) in db.query(model.path))


def uncovered_backups(db: Session) -> list[Backup]:
    """Finished backups whose original folder no library of their kind covers."""
    rows = db.query(Backup).filter(Backup.state == "done").order_by(Backup.id)
    return [b for b in rows if not _covered(db, b)]


def backup_is_missing(backup: Backup) -> bool:
    return any(p and not os.path.isfile(p) for p in (backup.backup_path, backup.clip_backup_path))


def delete_backups(db: Session, ids: list[int]) -> tuple[int, int, list[int]]:
    """Delete the chosen records and their files. A backup a library covers again is refused.
    Returns (deleted, bytes freed, refused ids)."""
    deleted = freed = 0
    refused: list[int] = []
    for backup_id in dict.fromkeys(ids):
        backup = db.get(Backup, backup_id)
        if backup is None:
            continue
        if backup.state != "done" or _covered(db, backup):
            refused.append(backup_id)
            continue
        freed += originals.delete(db, backup)
        deleted += 1
    return deleted, freed, refused
