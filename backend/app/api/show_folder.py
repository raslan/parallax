"""Where a show's folder is: the path a new one gets, and moving an existing one."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.services import show_health, show_options
from app.show_schemas import ShowFolderPreview

router = APIRouter(prefix="/shows", tags=["shows"])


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
