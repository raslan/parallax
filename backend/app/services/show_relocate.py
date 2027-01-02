"""Changing a show's folder: moving its files there, or following files already moved.

`Show.pending_move` is the journal of a move: written before the disk is touched and changed in the
same commit as the paths, so a restart knows whether to put things back or to finish.
"""

import errno
import json
import logging
import os
import secrets
import threading
from dataclasses import asdict, dataclass, field

from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.show import Show, ShowVideo
from app.services import (
    folder_paths,
    show_files,
    show_folder_copy,
    show_folder_plan,
    show_health,
    show_sync,
)
from app.services.path_map import PathMap
from app.services.show_folder_plan import AdoptPlan, MovePlan, Tree

logger = logging.getLogger(__name__)

MoveError = show_health.MoveError
_SYNCING = "This show is syncing. Stop the sync first."


class _Cancelled(Exception):
    pass


@dataclass
class Progress:
    old: str
    new: str
    active: bool = True
    phase: str = "moving"
    cancelling: bool = False
    files: int = 0
    files_done: int = 0
    size: int = 0
    size_done: int = 0
    error: str | None = None
    left: list[str] = field(default_factory=list)


_progress: dict[int, Progress] = {}
_phase_gate = threading.Lock()  # a cancel is either seen by the copy or refused


def status(show_id: int) -> dict | None:
    """The move that runs now, or how the last one since the app started went."""
    found = _progress.get(show_id)
    if found is None:
        return None
    left = [show_folder_plan.as_text(name) for name in found.left[:20]]
    return asdict(found) | {"left": left, "left_files": len(found.left)}


def forget(show_id: int) -> None:
    """For a new show: the id of a deleted one is given out again."""
    _progress.pop(show_id, None)


def cancel_move(show_id: int) -> None:
    """Stops a copy to another drive: the copied part is removed and the show stays where it is."""
    with _phase_gate:
        found = _progress.get(show_id)
        if found is None or not found.active:
            raise MoveError("No move is running for this show.")
        if found.phase != "copying":
            raise MoveError("This move is finishing, so it can no longer be cancelled.")
        found.cancelling = True


@dataclass
class _Note:
    """What `Show.pending_move` holds."""

    kind: str  # rename, or copy to another drive
    old: str
    new: str
    temp: str
    moved: bool = False  # the records point at the new folder
    tree: dict = field(default_factory=dict)

    def manifest(self) -> Tree:
        files = {rel: (size, mtime) for rel, (size, mtime) in self.tree["files"].items()}
        return Tree(files, self.tree["links"], self.tree["dirs"])


def _save(show_id: int, note: _Note | None) -> None:
    with SessionLocal() as db:
        if show := db.get(Show, show_id):
            show.pending_move = json.dumps(asdict(note)) if note else None
            db.commit()


def _renamed(old: str, new: str) -> PathMap:
    # The plain path last: both keys are the same when `old` has no link in it.
    return PathMap(dirs={os.path.realpath(old): os.path.realpath(new), old: new})


def _record(show_id: int, note: _Note) -> None:
    """The one commit that moves the show: every stored path and the journal's own step."""
    with SessionLocal() as db:
        show = db.get_one(Show, show_id)
        folder_paths.repath_show(db, _renamed(note.old, note.new))
        show.folder = note.new
        note.moved = True
        show.pending_move = json.dumps(asdict(note))
        db.commit()


def _move_disk(note: _Note, tree: Tree, journal: show_files.Journal, progress: Progress) -> None:
    if note.kind == "copy":

        def tick(size: int, files: int) -> None:
            if progress.cancelling:
                raise _Cancelled
            progress.size_done += size
            progress.files_done += files

        progress.phase, progress.size = "copying", tree.size * 2
        journal.made_trees.append(note.temp)
        show_folder_copy.copy_tree(note.old, note.temp, tree, tick)
        with _phase_gate:
            if progress.cancelling:
                raise _Cancelled
            progress.phase = "finishing"
        journal.rename(note.temp, note.new)
        # The originals are removed next, so the new name has to be on the drive first.
        show_folder_copy.sync_folder(os.path.dirname(note.new))
    else:
        journal.rename(note.old, note.new)


def _device(folder: str) -> int | None:
    try:
        return os.stat(folder).st_dev
    except OSError:
        return None


def _put_back(show_id: int, note: _Note, journal: show_files.Journal, device: int | None) -> bool:
    """`device` is the new folder's drive as it was: on another one, the copy is only out of
    sight."""
    journal.undo()
    here = os.path.isdir(note.old) and not os.path.lexists(note.temp)
    here = here and _device(os.path.dirname(note.new)) == device
    marked = os.path.join(note.new, show_folder_copy.MARKER)
    if not here or os.path.lexists(marked):
        logger.error("show %s: a failed move could not be put back yet", show_id)
        return False
    _save(show_id, None)
    return True


def _finish(show_id: int, note: _Note) -> list[str]:
    """After the records point at the new folder. Safe to run again after a stop."""
    marker = os.path.join(note.new, show_folder_copy.MARKER)
    if os.path.lexists(marker):
        os.remove(marker)
    moved = show_files.Journal()
    moved.moved.append((note.old, note.new))
    moved.follow()
    left: list[str] = []
    if note.kind == "copy":
        left = show_folder_copy.remove_copied(note.old, note.new, note.manifest())
    _save(show_id, None)
    return left


def _note(plan: MovePlan, kind: str) -> _Note:
    base = os.path.dirname(plan.new)
    temp = os.path.join(base, f".parallax-move-{secrets.token_hex(6)}")
    tree = asdict(plan.tree) if kind == "copy" else {}
    return _Note(kind, plan.old, plan.new, temp, tree=tree)


def _carry_out(show_id: int, plan: MovePlan, kind: str, progress: Progress) -> None:
    note = _note(plan, kind)
    device = _device(os.path.dirname(note.new))
    _save(show_id, note)
    journal = show_files.Journal()
    try:
        _move_disk(note, plan.tree, journal, progress)
        _record(show_id, note)
    except BaseException as e:
        if not _put_back(show_id, note, journal, device):
            raise MoveError(
                "The move failed and could not be undone yet. Nothing is lost: connect the drive "
                "and restart Parallax to put it back."
            ) from e
        raise
    try:
        progress.left = _finish(show_id, note)
    except Exception as e:
        logger.exception("show %s: moved, but the last step failed", show_id)
        raise MoveError(
            "The show is in its new folder, but tidying up the old one failed. Restart Parallax "
            "to finish it."
        ) from e


def _run(show_id: int, base: str, progress: Progress) -> None:
    with SessionLocal() as db:
        show = db.get_one(Show, show_id)
        plan = show_folder_plan.plan_move(db, show, base)
        if plan.refusal:
            raise MoveError(plan.refusal)
        if not plan.tree.names and not plan.tree.dirs:
            show.folder = plan.new
            db.commit()
            return
    progress.files = len(plan.tree.names)
    if plan.same_drive:
        try:
            _carry_out(show_id, plan, "rename", progress)
            return
        except OSError as e:
            # One drive mounted twice: the same device, yet nothing can be renamed across.
            if e.errno != errno.EXDEV:
                raise
        if not show_folder_plan.fits(plan.tree.size, plan.free):
            raise MoveError("There is not enough free space there for the show.")
    _carry_out(show_id, plan, "copy", progress)


def _work(show_id: int, base: str, progress: Progress) -> None:
    try:
        _run(show_id, base, progress)
    except _Cancelled:
        forget(show_id)  # everything is as it was before the move
    except MoveError as e:
        progress.error = str(e)
    except Exception as e:
        logger.exception("show %s: its folder could not be moved", show_id)
        why = (e.strerror if isinstance(e, OSError) else None) or "an unexpected error"
        progress.error = f"The move failed, so everything is back where it was: {why}."
    finally:
        progress.active = False
        show_health.let_go(show_id)


def _hold(show_id: int) -> None:
    show_health.hold(show_id)
    if show_sync.sync_active(show_id):
        show_health.let_go(show_id)
        raise MoveError(_SYNCING)


def preview_move(db: Session, show: Show, base: str) -> MovePlan:
    """What a move would do. Changes nothing."""
    plan = show_folder_plan.plan_move(db, show, base)
    if plan.refusal is None:
        if show_sync.sync_active(show.id):
            plan.refusal = _SYNCING
        elif show_health.locked(show.id):
            plan.refusal = "A move is already running for this show."
        else:
            plan.refusal = show_folder_plan.busy(db, plan.old, plan.new)
    return plan


def start_move(db: Session, show: Show, base: str) -> MovePlan:
    """Moves the show's whole folder in the background; `status` follows it."""
    _settle_earlier(db, show)
    plan = preview_move(db, show, base)
    if plan.refusal:
        raise MoveError(plan.refusal)
    _hold(show.id)
    progress = _progress[show.id] = Progress(plan.old, plan.new)
    args = (show.id, base, progress)
    threading.Thread(target=_work, args=args, name="show-move", daemon=True).start()
    return plan


def preview_adopt(db: Session, show: Show, new: str) -> AdoptPlan:
    plan = show_folder_plan.plan_adopt(db, show, new)
    if plan.refusal is None and show_sync.sync_active(show.id):
        plan.refusal = _SYNCING
    return plan


def adopt(db: Session, show: Show, new: str) -> AdoptPlan:
    """Points the show at a folder its files are already in. No file is moved or changed."""
    _settle_earlier(db, show)
    _hold(show.id)
    try:
        plan = preview_adopt(db, show, new)
        if plan.refusal:
            raise MoveError(plan.refusal)
        whole = os.path.isdir(new) and not show_health.folder_usable(plan.old)
        if whole:
            folder_paths.repath_show(db, _renamed(plan.old, new))
        for video_id, path in plan.paths.items():
            db.query(ShowVideo).filter_by(id=video_id).update({"path": path})
        show.folder, show.pending_move = new, None
        db.commit()
        _progress.pop(show.id, None)
        if whole:
            journal = show_files.Journal()
            journal.moved.append((plan.old, new))
            journal.follow()
    finally:
        show_health.let_go(show.id)
    show_health.refresh_missing(db, show)
    return plan


def _undo_after_restart(note: _Note) -> None:
    """The records still point at the old folder, so the disk goes back to it."""
    if note.kind == "rename":
        if not os.path.lexists(note.old) and os.path.isdir(note.new):
            os.rename(note.new, note.old)
        return
    if os.path.lexists(os.path.join(note.new, show_folder_copy.MARKER)):
        os.rename(note.new, note.temp)
    journal = show_files.Journal()
    journal.made_trees.append(note.temp)
    journal.undo()


def _reachable(note: _Note) -> bool:
    """Whether what the move left can be seen. An unmounted drive leaves an empty folder."""
    if note.moved and not show_health.folder_usable(note.new):
        return False
    if note.kind == "rename":
        return os.path.isdir(note.old) or os.path.isdir(note.new)
    if note.moved:
        old = os.path.dirname(note.old)
        return os.path.lexists(note.old) or show_health.folder_usable(old)
    return show_health.folder_usable(os.path.dirname(note.new))


def _settle(show_id: int) -> bool:
    """Puts back or finishes a move a stop interrupted. False while its drive is away."""
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is None or not show.pending_move:
            return True
        note = _Note(**json.loads(show.pending_move))
    if note.moved and os.path.isdir(note.temp) and not show_health.folder_usable(note.new):
        # A power cut can lose the last rename after the records were saved.
        os.rename(note.temp, note.new)
    if not _reachable(note):
        return False
    progress = Progress(note.old, note.new, active=False)
    if note.moved:
        progress.left = _finish(show_id, note)
    else:
        _undo_after_restart(note)
        if os.path.lexists(note.temp) or not os.path.isdir(note.old):
            return False
        _save(show_id, None)
        progress.error = "Parallax restarted during the move, so everything is back where it was."
    _progress[show_id] = progress
    return True


def _settle_earlier(db: Session, show: Show) -> None:
    """Before a new change: one that still cannot be settled gives way to it. Nothing of the show
    is in what stays behind, only a copy."""
    if not show.pending_move:
        return
    with show_health.exclusive(show.id):
        try:
            if not _settle(show.id):
                logger.warning("show %s: gave up on settling %s", show.id, show.pending_move[:300])
        except OSError:
            logger.exception("show %s: an unfinished move could not be settled", show.id)
    db.refresh(show)


def recover() -> None:
    """At startup, before anything reads a show's folder."""
    with SessionLocal() as db:
        ids = [i for (i,) in db.query(Show.id).filter(Show.pending_move.is_not(None))]
    for show_id in ids:
        try:
            if not _settle(show_id):
                logger.warning("show %s: a move is unfinished and its drive is away", show_id)
        except Exception:
            logger.exception("show %s: an unfinished move could not be settled", show_id)
