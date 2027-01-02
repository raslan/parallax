"""Where a show's folder is: the path a new one gets, and moving an existing one."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.show_lookup import find_show
from app.database import get_db
from app.services import show_folder_plan, show_health, show_options, show_relocate
from app.show_schemas import ShowFolderBody, ShowFolderOut, ShowFolderPreview

router = APIRouter(prefix="/shows", tags=["shows"])
_NAMED = 20


@router.get("/folder-preview", summary="Show which folder a new show would get")
def new_folder_preview(
    name: str, base_dir: str | None = None, db: Session = Depends(get_db)
) -> ShowFolderPreview:
    """Read-only. Makes the path the same way creating the show does, and says when it could not
    be used. Nothing is created."""
    try:
        folder = show_options.resolve_folder(db, name, None, base_dir)
    except ValueError as e:
        return ShowFolderPreview(folder=None, exists=False, problem=str(e))
    return ShowFolderPreview(
        folder=folder,
        exists=show_health.folder_usable(folder),
        problem=show_options.TAKEN if show_options.folder_taken(db, folder) else None,
    )


@router.post("/{show_id}/folder", summary="Move a show to another base folder")
def change_folder(
    show_id: int, body: ShowFolderBody, db: Session = Depends(get_db)
) -> ShowFolderOut:
    """Moves everything in the show's folder, or with `move` off only points the show at a folder
    its files are already in. A move runs in the background and undoes itself when it fails. It is
    refused while the show syncs or something else works in the folder, and never overwrites."""
    show = find_show(db, show_id)
    try:
        base = show_options.full_path(body.base_dir)
        if body.move:
            act = show_relocate.preview_move if body.dry_run else show_relocate.start_move
            return _move_out(act(db, show, base), started=not body.dry_run)
        target = show_folder_plan.adopt_target(show, base)
        adopt = show_relocate.preview_adopt if body.dry_run else show_relocate.adopt
        return _adopt_out(adopt(db, show, target))
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    except show_health.HealthError as e:
        raise HTTPException(e.status, str(e)) from None


@router.post("/{show_id}/folder/cancel", summary="Cancel a move to another drive", status_code=204)
def cancel_folder_move(show_id: int, db: Session = Depends(get_db)) -> None:
    """Works while the files are being copied. The copied part is removed and the show stays in
    its old folder; its live stream's `move` is null once that is done."""
    find_show(db, show_id)
    try:
        show_relocate.cancel_move(show_id)
    except show_health.HealthError as e:
        raise HTTPException(e.status, str(e)) from None


def _move_out(plan: show_folder_plan.MovePlan, started: bool) -> ShowFolderOut:
    return ShowFolderOut(
        old_folder=plan.old,
        new_folder=plan.new,
        refusal=plan.refusal,
        started=started,
        files=len(plan.tree.names),
        size=plan.tree.size,
        untracked_files=len(plan.untracked),
        untracked=plan.untracked[:_NAMED],
        same_drive=plan.same_drive,
        free=plan.free,
        episodes=0,
        found=0,
        missing=[],
    )


def _adopt_out(plan: show_folder_plan.AdoptPlan) -> ShowFolderOut:
    return ShowFolderOut(
        old_folder=plan.old,
        new_folder=plan.new,
        refusal=plan.refusal,
        started=False,
        same_drive=True,
        free=0,
        files=len(plan.left.names),
        size=plan.left.size,
        untracked_files=len(plan.untracked),
        untracked=plan.untracked[:_NAMED],
        episodes=len(plan.paths),
        found=len(plan.paths) - len(plan.missing),
        missing=plan.missing[:_NAMED],
    )
