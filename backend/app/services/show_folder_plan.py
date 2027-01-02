"""What changing a show's folder would do: everything on disk it touches, or why it cannot."""

import os
import shutil
import stat
from collections.abc import Iterable
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from app.models.job import Job, JobStatus
from app.models.library_folder import LibraryFolder
from app.models.original import Backup
from app.models.show import Show, ShowVideo, ShowVideoState
from app.services import folder_busy, show_delete, show_files, show_health, show_options

_SPARE = 64 * 1024 * 1024  # left free on a drive that takes a copy
_LISTED = (ShowVideoState.FILED, ShowVideoState.MISSING)


@dataclass
class Tree:
    """Everything under a folder, by its path inside it. Links are never followed."""

    files: dict[str, tuple[int, int]] = field(default_factory=dict)  # size, mtime in ns
    links: dict[str, str] = field(default_factory=dict)
    dirs: list[str] = field(default_factory=list)  # parents first
    odd: list[str] = field(default_factory=list)  # pipes, sockets and the like

    @property
    def size(self) -> int:
        return sum(size for size, _ in self.files.values())

    @property
    def names(self) -> list[str]:
        return sorted([*self.files, *self.links])


def _raise(error: OSError) -> None:
    raise error


def scan(root: str, skip: str | None = None) -> Tree:
    """`skip` is a folder inside to leave out. Raises OSError for a folder that cannot be read."""
    tree = Tree()
    for here, dirnames, filenames in os.walk(root, onerror=_raise):
        for name in [*dirnames, *filenames]:
            path = os.path.join(here, name)
            rel = os.path.relpath(path, root)
            st = os.lstat(path)
            if stat.S_ISLNK(st.st_mode):
                tree.links[rel] = os.readlink(path)
            elif stat.S_ISREG(st.st_mode):
                tree.files[rel] = (st.st_size, st.st_mtime_ns)
            elif not stat.S_ISDIR(st.st_mode):
                tree.odd.append(rel)
            elif path != skip:
                tree.dirs.append(rel)
        dirnames[:] = [d for d in dirnames if os.path.join(here, d) != skip]
    return tree


def as_text(name: str) -> str:
    """A file name as it can be sent: one that is not valid UTF-8 cannot be put in JSON."""
    return name.encode(errors="replace").decode()


def _within(path: str, folders: Iterable[str]) -> bool:
    return any(path == f or path.startswith(f.rstrip("/") + "/") for f in folders)


def _breaking_link(root: str, links: dict[str, str]) -> str | None:
    """A working link that the move would break: absolute into the folder, or relative out of it."""
    roots = {root, os.path.realpath(root)}
    for rel, target in links.items():
        full = os.path.normpath(os.path.join(root, os.path.dirname(rel), target))
        if os.path.isabs(target) == _within(full, roots) and os.path.exists(full):
            return rel
    return None


def _untracked(db: Session, show: Show, tree: Tree) -> list[str]:
    """The files in a show's folder that Parallax neither downloaded nor wrote."""
    root = os.path.normpath(show.folder)
    known = set(show_delete.plan(db, show, skip_outside=True).files)
    for backup, clip in db.query(Backup.backup_path, Backup.clip_backup_path):
        known |= {p for p in (backup, clip) if p}
    return [
        as_text(rel)
        for rel in tree.names
        if os.path.join(root, rel) not in known and not rel.startswith(".pending/sync-")
    ]


@dataclass
class MovePlan:
    old: str
    new: str
    tree: Tree = field(default_factory=Tree)
    untracked: list[str] = field(default_factory=list)
    same_drive: bool = True
    free: int = 0
    refusal: str | None = None

    @property
    def fits(self) -> bool:
        return self.same_drive or fits(self.tree.size, self.free)


def fits(size: int, free: int) -> bool:
    return free >= size + _SPARE


def _has_files(db: Session, show: Show) -> bool:
    paths = db.query(ShowVideo.id).filter(ShowVideo.show_id == show.id, ShowVideo.path.is_not(None))
    return paths.first() is not None


def _bad_target(db: Session, show: Show, base: str, old: str, new: str) -> str | None:
    if not os.path.isdir(base):
        return f"There is no folder {base}. If it is on a drive, connect it first."
    if new == old or (os.path.exists(new) and os.path.exists(old) and os.path.samefile(new, old)):
        return "The show is already in this folder."
    real_old, real_new = os.path.realpath(old), os.path.realpath(new)
    if _within(real_new, [real_old]) or _within(real_old, [real_new]):
        return "One of the two folders is inside the other. Pick another base folder."
    if show_options.folder_taken(db, new, skip=show.id):
        return f"{show_options.TAKEN}."
    if os.path.islink(new) or (os.path.lexists(new) and not os.path.isdir(new)):
        return f"There is already something else at {new}."
    if os.path.isdir(new) and os.listdir(new):
        return (
            f"{new} already holds files, and a move never mixes or overwrites. Pick another base "
            "folder, or choose that the files are already there."
        )
    if not os.access(base, os.W_OK | os.X_OK):
        return f"Parallax is not allowed to write in {base}."
    return None


def _bad_source(db: Session, old: str) -> str | None:
    if os.path.islink(old):
        return (
            "The show's folder is a link to another folder. Move that folder yourself, then "
            "choose that the files are already there."
        )
    for (path,) in db.query(LibraryFolder.path).filter(LibraryFolder.removed_at.is_(None)):
        if _within(os.path.realpath(path), [os.path.realpath(old)]):
            return (
                f"{path} is a folder of your libraries (Settings → Libraries), and moving it would "
                "leave that library empty. Move the files yourself, then choose that the files are "
                "already there."
            )
    return None


def _bad_contents(old: str, tree: Tree) -> str | None:
    if tree.odd:
        return f"{as_text(tree.odd[0])} in the show's folder is not a normal file and can't move."
    if link := _breaking_link(old, tree.links):
        return f"{as_text(link)} in the show's folder is a link the move would break."
    return None


def busy(db: Session, old: str, new: str) -> str | None:
    """Asked before the show is held, because a held show counts as working."""
    working = Job.status.in_([JobStatus.PENDING, JobStatus.RUNNING])
    if folder_busy.is_busy(db, [old, new], working):
        return "Something is working in one of these folders. Wait for it to finish."
    return None


def plan_move(db: Session, show: Show, base: str) -> MovePlan:
    """Everything in the show's folder moves, the files Parallax does not track included."""
    old = os.path.normpath(show.folder)
    plan = MovePlan(old, show_options.folder_in(base, show.name))
    plan.refusal = _bad_target(db, show, base, old, plan.new)
    if plan.refusal:
        return plan
    if not show_health.folder_usable(old):
        if _has_files(db, show):
            plan.refusal = (
                "The show's folder is missing or empty. Check that its drive is connected."
            )
        return plan
    plan.refusal = _bad_source(db, old)
    if plan.refusal:
        return plan
    try:
        plan.tree = scan(old)
        plan.same_drive = os.stat(old).st_dev == os.stat(base).st_dev
        plan.free = shutil.disk_usage(base).free
    except OSError as e:
        plan.refusal = f"The show's folder could not be read: {e.strerror or e}."
        return plan
    plan.untracked = _untracked(db, show, plan.tree)
    plan.refusal = _bad_contents(old, plan.tree)
    if plan.refusal is None and not plan.fits:
        plan.refusal = "There is not enough free space there for the show."
    return plan


@dataclass
class AdoptPlan:
    """Pointing a show at a folder its files are already in."""

    old: str
    new: str
    paths: dict[int, str] = field(default_factory=dict)  # video id -> its path from now on
    missing: list[str] = field(default_factory=list)  # titles not found in the new folder
    left: Tree = field(default_factory=Tree)  # what is still in the old folder
    untracked: list[str] = field(default_factory=list)
    refusal: str | None = None


def adopt_target(show: Show, base: str) -> str:
    """The show's name in the base folder, or the name its folder has now when only that one is
    there, as after moving a folder by hand."""
    named = show_options.folder_in(base, show.name)
    same = os.path.join(os.path.dirname(named), os.path.basename(os.path.normpath(show.folder)))
    return same if os.path.isdir(same) and not os.path.isdir(named) else named


def _new_path(show: Show, old: str, new: str, video: ShowVideo) -> str:
    path = os.path.normpath(video.path or "")
    for root in (old, os.path.realpath(old)):
        if _within(path, [root]):
            return os.path.join(new, os.path.relpath(path, root))
    # Filed before an earlier folder change that did not follow: only its season folder is known.
    season = os.path.basename(show_files.season_dir(new, video.season or 1))
    return os.path.join(new, season, os.path.basename(path))


def plan_adopt(db: Session, show: Show, new: str) -> AdoptPlan:
    old = os.path.normpath(show.folder)
    plan = AdoptPlan(old, new)
    states = [ShowVideoState.HELD, ShowVideoState.DOWNLOADING]
    waiting = db.query(ShowVideo.id).filter(
        ShowVideo.show_id == show.id, ShowVideo.state.in_(states)
    )
    if waiting.first() is not None:
        plan.refusal = (
            "Approve or reject the held videos, and wait for downloads, before changing the folder"
        )
    elif new == old:
        plan.refusal = "The show is already in this folder."
    elif show_options.folder_taken(db, new, skip=show.id):
        plan.refusal = show_options.TAKEN
    if plan.refusal:
        return plan
    rows = db.query(ShowVideo).filter(
        ShowVideo.show_id == show.id, ShowVideo.state.in_(_LISTED), ShowVideo.path.is_not(None)
    )
    for v in rows.order_by(ShowVideo.season, ShowVideo.episode):
        plan.paths[v.id] = _new_path(show, old, new, v)
        if not os.path.isfile(plan.paths[v.id]):
            plan.missing.append(v.title or "Untitled")
    if os.path.isdir(old) and not _within(old, [new]):
        try:
            plan.left = scan(old, skip=new)
            plan.untracked = _untracked(db, show, plan.left)
        except OSError:
            pass
    return plan
