import os

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.show import Show, ShowSource
from app.schemas import (
    ShowCreate,
    ShowOut,
    ShowPlaylistOut,
    ShowProbeBody,
    ShowProbeOut,
    ShowSourceCreate,
    ShowSourceOut,
    ShowSourceUpdate,
    ShowsSettings,
    ShowUpdate,
    ShowVideoOut,
    ShowVideosBody,
)
from app.services import show_listing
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


def _probed(url: str, *, playlists: bool = True) -> show_listing.Probe:
    try:
        return show_listing.probe_url(url.strip(), playlists=playlists)
    except show_listing.ListingError as e:
        raise HTTPException(400, str(e)) from None


def _check_season_free(show: Show, number: int, *, skip: int | None = None) -> None:
    for s in show.sources:
        if s.id != skip and s.season_rule == "fixed" and s.season_number == number:
            raise HTTPException(409, f"Season {number} is already used by another source")


def _get_source(show: Show, source_id: int) -> ShowSource:
    source = next((s for s in show.sources if s.id == source_id), None)
    if source is None:
        raise HTTPException(404, "Source not found")
    return source


@router.post("/probe", summary="Look up a channel or playlist link")
def probe(body: ShowProbeBody) -> ShowProbeOut:
    found = _probed(body.url)
    return ShowProbeOut(
        kind=found.kind,
        id=found.id,
        title=found.title,
        playlists=[ShowPlaylistOut(id=p.id, title=p.title, url=p.url) for p in found.playlists],
        supports_sections=found.supports_sections,
    )


@router.post("/videos", summary="List the videos of a channel or playlist link")
def list_videos(body: ShowVideosBody) -> list[ShowVideoOut]:
    try:
        entries = show_listing.list_entries(body.url.strip(), shorts=body.shorts, live=body.live)
    except show_listing.ListingError as e:
        raise HTTPException(400, str(e)) from None
    return [
        ShowVideoOut(
            video_id=e.video_id,
            title=e.title,
            duration=e.duration,
            thumbnail=e.thumbnail,
            uploader=e.uploader,
            section=e.section,
        )
        for e in entries
    ]


@router.post("/{show_id}/sources", summary="Add a source to a show", status_code=201)
def add_source(
    show_id: int, body: ShowSourceCreate, db: Session = Depends(get_db)
) -> ShowSourceOut:
    show = _get(db, show_id)
    if body.season_rule == "fixed":
        _check_season_free(show, body.season_number)
    found = _probed(body.url, playlists=False)
    source = ShowSource(
        url=body.url.strip(),
        kind=found.kind,
        title=found.title,
        position=max((s.position for s in show.sources), default=-1) + 1,
        season_rule=body.season_rule,
        season_number=body.season_number,
        hold_for_review=body.hold_for_review,
        include_shorts=body.include_shorts and found.supports_sections,
        include_live=body.include_live and found.supports_sections,
        first_sync_mode=body.first_sync_mode,
        first_sync_value=body.first_sync_value,
    )
    show.sources.append(source)
    db.commit()
    return ShowSourceOut.model_validate(source)


@router.patch("/{show_id}/sources/{source_id}", summary="Change a source")
def update_source(
    show_id: int, source_id: int, body: ShowSourceUpdate, db: Session = Depends(get_db)
) -> ShowSourceOut:
    show = _get(db, show_id)
    source = _get_source(show, source_id)
    changes = body.model_dump(exclude_unset=True, exclude_none=True)
    rule = changes.get("season_rule", source.season_rule)
    number = changes.get("season_number", source.season_number)
    if rule == "fixed":
        _check_season_free(show, number, skip=source.id)
    for key, value in changes.items():
        setattr(source, key, value)
    db.commit()
    return ShowSourceOut.model_validate(source)


@router.delete("/{show_id}/sources/{source_id}", summary="Remove a source", status_code=204)
def delete_source(show_id: int, source_id: int, db: Session = Depends(get_db)) -> None:
    show = _get(db, show_id)
    show.sources.remove(_get_source(show, source_id))
    for i, s in enumerate(show.sources):
        s.position = i
    db.commit()


@router.delete("/{show_id}", summary="Delete a show's records, never its files", status_code=204)
def delete_show(show_id: int, db: Session = Depends(get_db)) -> None:
    db.delete(_get(db, show_id))
    db.commit()
