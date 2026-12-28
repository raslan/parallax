import json
import os
from collections.abc import Iterator

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import get_db
from app.services.common import is_folder_entry, is_ignored_dir, is_text_name
from app.services.folder_walk import walk_folders

router = APIRouter(tags=["health"])


@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


def _directory(path: str) -> str:
    try:
        resolved = os.path.realpath(path)
    except Exception as exc:
        raise HTTPException(400, "Invalid path") from exc
    if not os.path.isdir(resolved):
        raise HTTPException(404, "Not a directory")
    return resolved


@router.get("/fs/browse")
def fs_browse(
    path: str = Query("/media"),
    scanned_only: bool = Query(False, description="Leave out folders a library scan skips"),
):
    resolved = _directory(path)
    try:
        entries = os.scandir(resolved)
        dirs = sorted(
            e.name
            for e in entries
            if is_folder_entry(e)
            and is_text_name(e.name)
            and not e.name.startswith(".")
            and not (scanned_only and is_ignored_dir(e.name))
        )
    except PermissionError as exc:
        raise HTTPException(403, "Permission denied") from exc
    parent = str(os.path.dirname(resolved)) if resolved != "/" else None
    return {"path": resolved, "parent": parent, "dirs": dirs}


@router.get(
    "/fs/folders",
    response_class=StreamingResponse,
    responses={200: {"content": {"application/x-ndjson": {}}}},
)
def fs_folders(
    path: str = Query("/media"),
    scanned_only: bool = Query(False, description="Leave out folders a library scan skips"),
):
    """Every folder below a path, sent while the disk is read. Each line is a JSON list of paths
    relative to it, and the last line is `{"done": true}`."""
    top = _directory(path)

    def lines() -> Iterator[str]:
        for batch in walk_folders(top, scanned_only):
            yield json.dumps(batch) + "\n"
        yield json.dumps({"done": True}) + "\n"

    return StreamingResponse(lines(), media_type="application/x-ndjson")
