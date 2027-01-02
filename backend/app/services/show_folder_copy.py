"""Copying a show's folder to another drive, and removing only what was copied and checked."""

import errno
import hashlib
import logging
import os
import stat
from collections.abc import Callable

from app.services.file_props import copy_props
from app.services.show_folder_plan import Tree, as_text, scan

logger = logging.getLogger(__name__)

# In a copy that is not the show's folder yet, so a restart can tell it from the user's own files.
MARKER = ".parallax-moving"
_CHUNK = 4 * 1024 * 1024

Tick = Callable[[int, int], None]


class Changed(OSError):
    def __init__(self) -> None:
        super().__init__(errno.EBUSY, "Files in the show's folder changed while it was copied")


def _digest(path: str, tick: Tick) -> bytes:
    digest = hashlib.blake2b()
    with open(path, "rb") as f:
        while chunk := f.read(_CHUNK):
            digest.update(chunk)
            tick(len(chunk), 0)
    return digest.digest()


def _copy_file(src: str, dest: str, tick: Tick) -> None:
    """Copies one file, then reads the copy back from the drive and compares it."""
    digest = hashlib.blake2b()
    with open(src, "rb") as a, open(dest, "xb") as b:
        while chunk := a.read(_CHUNK):
            b.write(chunk)
            digest.update(chunk)
            tick(len(chunk), 0)
        b.flush()
        os.fsync(b.fileno())
        # Otherwise the check would read memory instead of the drive.
        os.posix_fadvise(b.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
    if _digest(dest, tick) != digest.digest():
        raise OSError(errno.EIO, f"The copy of {as_text(os.path.basename(src))} does not match")
    copy_props(src, dest)
    tick(0, 1)


def sync_folder(path: str) -> None:
    """Puts the names in a folder on the drive, which syncing its files does not promise."""
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    except OSError as e:
        # Some network and FUSE drives cannot do it for a folder.
        if e.errno not in (errno.EINVAL, errno.ENOTSUP, errno.ENOSYS):
            raise
    finally:
        os.close(fd)


def copy_tree(old: str, dest: str, tree: Tree, tick: Tick) -> None:
    """Copies everything in `tree` into the new folder `dest`. `tick` is told the bytes handled,
    twice the size in all because every copy is read back, and the files done."""
    os.mkdir(dest)
    with open(os.path.join(dest, MARKER), "x"):
        pass
    for rel in tree.dirs:
        os.mkdir(os.path.join(dest, rel))
    for rel in tree.files:
        _copy_file(os.path.join(old, rel), os.path.join(dest, rel), tick)
    for rel, target in tree.links.items():
        os.symlink(target, os.path.join(dest, rel))
    for folder in [dest, *(os.path.join(dest, rel) for rel in tree.dirs)]:
        sync_folder(folder)
    for rel in reversed(tree.dirs):
        copy_props(os.path.join(old, rel), os.path.join(dest, rel))
    copy_props(old, dest)
    if scan(old) != tree:
        raise Changed


def _still(path: str, size: int, mtime_ns: int) -> bool:
    st = os.lstat(path)
    return stat.S_ISREG(st.st_mode) and (st.st_size, st.st_mtime_ns) == (size, mtime_ns)


def _remove(old: str, new: str, tree: Tree) -> None:
    for rel, (size, mtime_ns) in tree.files.items():
        src, copy = os.path.join(old, rel), os.path.join(new, rel)
        try:
            if _still(src, size, mtime_ns) and os.lstat(copy).st_size == size:
                os.remove(src)
        except FileNotFoundError:
            pass  # removed before a restart, or by the user
        except OSError as e:
            logger.warning("left %s in the old folder: %s", src, e)
    for rel, target in tree.links.items():
        src = os.path.join(old, rel)
        try:
            if os.readlink(src) == target and os.path.islink(os.path.join(new, rel)):
                os.remove(src)
        except FileNotFoundError:
            pass  # removed before a restart, or by the user
        except OSError as e:
            logger.warning("left %s in the old folder: %s", src, e)
    for folder in [*(os.path.join(old, rel) for rel in reversed(tree.dirs)), old]:
        try:
            os.rmdir(folder)
        except OSError:
            pass  # something is still in it


def remove_copied(old: str, new: str, tree: Tree) -> list[str]:
    """Removes from the old folder each file that is unchanged since it was copied and checked,
    then the folders left empty. Returns the files that stayed."""
    _remove(old, new, tree)
    if not os.path.isdir(old):
        return []
    try:
        return scan(old).names
    except OSError:
        return []
