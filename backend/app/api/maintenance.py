"""Server maintenance: tasks run on demand that list what they would remove and remove only what
the user confirms."""

import os

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.services import maintenance

router = APIRouter(prefix="/maintenance", tags=["maintenance"])


class LeftoverFile(BaseModel):
    path: str
    name: str
    folder: str
    size: int
    kind: str = Field(
        description="`partial` (an unfinished download) or `piece` (an unmerged part)"
    )


class LeftoverList(BaseModel):
    items: list[LeftoverFile]
    total_bytes: int


class PathsRequest(BaseModel):
    paths: list[str] = Field(max_length=10000)


class PathFailure(BaseModel):
    path: str
    error: str


class LeftoverResult(BaseModel):
    deleted: list[str]
    failed: list[PathFailure]


def _refuse_while_downloading(db: Session) -> None:
    if maintenance.downloads_active(db):
        raise HTTPException(
            409, "A download is running. Wait for it to finish, then look for leftovers again."
        )


@router.get("/download-leftovers", response_model=LeftoverList)
def list_download_leftovers(db: Session = Depends(get_db)):
    """Find the files interrupted downloads left in library folders. Nothing is deleted. Answers
    409 while a download is running, because its unfinished files are not leftovers."""
    _refuse_while_downloading(db)
    found = maintenance.find_leftovers(maintenance.library_roots(db))
    items = [
        LeftoverFile(
            path=f.path,
            name=os.path.basename(f.path),
            folder=os.path.dirname(f.path),
            size=f.size,
            kind=f.kind,
        )
        for f in found
    ]
    return LeftoverList(items=items, total_bytes=sum(i.size for i in items))


@router.post("/download-leftovers/delete", response_model=LeftoverResult)
def delete_download_leftovers(body: PathsRequest, db: Session = Depends(get_db)):
    """Delete the chosen leftover files. A path that is not a leftover inside a library folder now
    is refused and listed in `failed`. Answers 409 while a download is running."""
    _refuse_while_downloading(db)
    deleted, failed = maintenance.delete_leftovers(maintenance.library_roots(db), body.paths)
    return LeftoverResult(deleted=deleted, failed=[PathFailure(**f) for f in failed])


class DeprecatedItem(BaseModel):
    id: str
    name: str
    reason: str
    path: str
    size: int


class DeprecatedList(BaseModel):
    items: list[DeprecatedItem]
    total_bytes: int


class DeprecatedRequest(BaseModel):
    ids: list[str] = Field(max_length=100)


@router.get("/deprecations", response_model=DeprecatedList)
def list_deprecations():
    """List what replaced features left in the data folder. Nothing is deleted."""
    items = [
        DeprecatedItem(id=d.id, name=d.name, reason=d.reason, path=d.path, size=size)
        for d, size in maintenance.find_deprecated()
    ]
    return DeprecatedList(items=items, total_bytes=sum(i.size for i in items))


@router.post("/deprecations/delete", response_model=LeftoverResult)
def delete_deprecations(body: DeprecatedRequest):
    """Delete the chosen deprecated items. An id that names none is listed in `failed`."""
    deleted, failed = maintenance.delete_deprecated(body.ids)
    return LeftoverResult(deleted=deleted, failed=[PathFailure(**f) for f in failed])


class OrphanBackup(BaseModel):
    id: int
    kind: str
    name: str
    original_path: str
    size: int
    missing: bool = Field(description="The backup file is not on disk (a drive may be unplugged)")


class OrphanBackupList(BaseModel):
    items: list[OrphanBackup]
    total_bytes: int


class IdsRequest(BaseModel):
    ids: list[int] = Field(max_length=10000)


class OrphanDeleteResult(BaseModel):
    deleted: int
    freed_bytes: int
    refused: list[int]


@router.get("/orphan-backups", response_model=OrphanBackupList)
def list_orphan_backups(db: Session = Depends(get_db)):
    """List the kept backups that no library of their type covers. Nothing is deleted."""
    items = [
        OrphanBackup(
            id=b.id,
            kind=b.kind,
            name=os.path.basename(b.backup_path),
            original_path=b.original_path,
            size=b.backup_size + (b.clip_size or 0),
            missing=maintenance.backup_is_missing(b),
        )
        for b in maintenance.uncovered_backups(db)
    ]
    return OrphanBackupList(items=items, total_bytes=sum(i.size for i in items if not i.missing))


@router.post("/orphan-backups/delete", response_model=OrphanDeleteResult)
def delete_orphan_backups(body: IdsRequest, db: Session = Depends(get_db)):
    """Delete the chosen backups and their records. A backup a library covers again is refused."""
    deleted, freed, refused = maintenance.delete_backups(db, body.ids)
    return OrphanDeleteResult(deleted=deleted, freed_bytes=freed, refused=refused)
