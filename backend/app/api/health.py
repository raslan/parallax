import os

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import get_db
from app.services.common import is_ignored_dir

router = APIRouter(tags=["health"])


@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


@router.get("/fs/browse")
def fs_browse(
    path: str = Query("/media"),
    scanned_only: bool = Query(False, description="Leave out folders a library scan skips"),
):
    # Resolve and validate — prevent path traversal
    try:
        resolved = os.path.realpath(path)
    except Exception as exc:
        raise HTTPException(400, "Invalid path") from exc
    if not os.path.isdir(resolved):
        raise HTTPException(404, "Not a directory")
    try:
        entries = os.scandir(resolved)
        dirs = sorted(
            e.name
            for e in entries
            if e.is_dir(follow_symlinks=True)
            and not e.name.startswith(".")
            and not (scanned_only and is_ignored_dir(e.name))
        )
    except PermissionError as exc:
        raise HTTPException(403, "Permission denied") from exc
    parent = str(os.path.dirname(resolved)) if resolved != "/" else None
    return {"path": resolved, "parent": parent, "dirs": dirs}
