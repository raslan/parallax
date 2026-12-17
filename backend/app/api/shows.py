import os

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.show import Show
from app.schemas import ShowCreate, ShowOut, ShowsSettings, ShowUpdate
from app.services.show_options import get_base_dir, resolve_folder, safe_show_name, set_base_dir

router = APIRouter(prefix="/shows", tags=["shows"])


def _get(db: Session, show_id: int) -> Show:
    show = db.get(Show, show_id)
    if show is None:
        raise HTTPException(404, "Show not found")
    return show


def _checked_name(name: str) -> str:
    try:
        return safe_show_name(name)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None


def _checked_folder(path: str) -> str:
    path = path.strip()
    if not os.path.isabs(path):
        raise HTTPException(400, "The folder must be a full path")
    return path


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A show with that name already exists") from None


@router.get("/settings", summary="Get the base folder for new shows")
def get_settings(db: Session = Depends(get_db)) -> ShowsSettings:
    return ShowsSettings(base_dir=get_base_dir(db))


@router.put("/settings", summary="Set the base folder for new shows")
def put_settings(body: ShowsSettings, db: Session = Depends(get_db)) -> ShowsSettings:
    path = _checked_folder(body.base_dir)
    set_base_dir(db, path)
    return ShowsSettings(base_dir=path)


@router.get("", summary="List shows")
def list_shows(db: Session = Depends(get_db)) -> list[ShowOut]:
    rows = db.query(Show).order_by(Show.name).all()
    return [ShowOut.model_validate(r) for r in rows]


@router.post("", summary="Create a show", status_code=201)
def create_show(body: ShowCreate, db: Session = Depends(get_db)) -> ShowOut:
    name = _checked_name(body.name)
    override = _checked_folder(body.folder) if body.folder and body.folder.strip() else None
    show = Show(name=name, folder=resolve_folder(db, name, override))
    db.add(show)
    _commit(db)
    return ShowOut.model_validate(show)


@router.get("/{show_id}", summary="Get one show")
def get_show(show_id: int, db: Session = Depends(get_db)) -> ShowOut:
    return ShowOut.model_validate(_get(db, show_id))


@router.patch("/{show_id}", summary="Change a show")
def update_show(show_id: int, body: ShowUpdate, db: Session = Depends(get_db)) -> ShowOut:
    show = _get(db, show_id)
    if body.name is not None:
        show.name = _checked_name(body.name)
    if body.folder is not None:
        show.folder = _checked_folder(body.folder)
    if body.episode_order is not None:
        show.episode_order = body.episode_order
    if body.write_metadata is not None:
        show.write_metadata = body.write_metadata
    _commit(db)
    return ShowOut.model_validate(show)


@router.delete("/{show_id}", summary="Delete a show's records, never its files", status_code=204)
def delete_show(show_id: int, db: Session = Depends(get_db)) -> None:
    db.delete(_get(db, show_id))
    db.commit()
