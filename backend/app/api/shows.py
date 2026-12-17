import asyncio
import json
import os
import threading
from contextlib import contextmanager
from urllib.parse import urlsplit, urlunsplit

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import SessionLocal, get_db
from app.models.show import Show, ShowSeason, ShowSource, ShowVideo, ShowVideoState
from app.services import (
    show_delete,
    show_health,
    show_listing,
    show_move,
    show_reorder,
    show_review,
    show_seasons,
    show_source_change,
    show_sync,
    show_video_source,
)
from app.services.common import spawn
from app.services.show_options import get_base_dir, resolve_folder, safe_show_name, set_base_dir
from app.show_schemas import (
    ShowApproveAllBody,
    ShowApproveAllOut,
    ShowApproveBody,
    ShowBulkBody,
    ShowBulkOut,
    ShowCreate,
    ShowCutBody,
    ShowEpisodeOut,
    ShowMoveBody,
    ShowMoveOut,
    ShowOut,
    ShowPlaylistOut,
    ShowProbeBody,
    ShowProbeOut,
    ShowRemovalPreview,
    ShowReorderBody,
    ShowReorderOut,
    ShowSectionChange,
    ShowSourceChangePreview,
    ShowSourceCreate,
    ShowSourceOut,
    ShowSourceRemovalPreview,
    ShowSourcesBulkBody,
    ShowSourceUpdate,
    ShowsSettings,
    ShowSyncAllOut,
    ShowSyncStarted,
    ShowUpdate,
    ShowVideoOut,
    ShowVideosBody,
)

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
    return os.path.normpath(path)


def _check_folder_free(db: Session, folder: str, *, skip: int | None = None) -> None:
    mine = folder.lower().rstrip("/") + "/"
    for other_id, other in db.query(Show.id, Show.folder):
        theirs = other.lower().rstrip("/") + "/"
        if other_id != skip and (mine.startswith(theirs) or theirs.startswith(mine)):
            raise HTTPException(409, "Another show already uses this folder or one beside it")


def _refuse_while_syncing(show_id: int) -> None:
    if show_sync.sync_active(show_id):
        raise HTTPException(409, "This show is syncing. Stop the sync first.")


@contextmanager
def _exclusive(show_id: int):
    """Refuses with 409 while a move, cut or reorder holds the show."""
    try:
        with show_health.exclusive(show_id):
            yield
    except show_health.MoveError as e:
        raise HTTPException(409, str(e)) from None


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


def _owned_seasons(db: Session, show: Show) -> set[int]:
    """Ids of the sources whose own season already exists."""
    keys = db.query(ShowSeason.key).filter(
        ShowSeason.show_id == show.id, ShowSeason.key.like("source:%")
    )
    return {int(k.removeprefix("source:")) for (k,) in keys if k.removeprefix("source:").isdigit()}


def _out(db: Session, show: Show, *, with_numbers: bool = False) -> ShowOut:
    counted = (
        db.query(ShowVideo.state, func.count())
        .filter(ShowVideo.show_id == show.id)
        .group_by(ShowVideo.state)
        .all()
    )
    by_state: dict[str, int] = {row[0]: row[1] for row in counted}
    seasons = (
        db.query(func.count(func.distinct(ShowVideo.season)))
        .filter(
            ShowVideo.show_id == show.id,
            ShowVideo.state.in_([ShowVideoState.FILED, ShowVideoState.MISSING]),
        )
        .scalar()
    )
    owned = _owned_seasons(db, show) if with_numbers else set()
    out = ShowOut.model_validate(show)
    return out.model_copy(
        update={
            "sources": [s.model_copy(update={"season_locked": s.id in owned}) for s in out.sources],
            "episode_count": by_state.get(ShowVideoState.FILED, 0)
            + by_state.get(ShowVideoState.MISSING, 0),
            "season_count": seasons or 0,
            "held_count": by_state.get(ShowVideoState.HELD, 0),
            "missing_count": by_state.get(ShowVideoState.MISSING, 0),
            "syncing": show_sync.sync_active(show.id),
            "has_poster": os.path.isfile(os.path.join(show.folder, "poster.jpg")),
            "season_numbers_in_use": (
                sorted(show_seasons.used_numbers(db, show)) if with_numbers else []
            ),
        }
    )


@router.get("/{show_id}/poster", summary="A show's poster", response_class=FileResponse)
def show_poster(show_id: int, db: Session = Depends(get_db)) -> FileResponse:
    show = _get(db, show_id)
    path = os.path.join(show.folder, "poster.jpg")
    if not os.path.isfile(path):
        raise HTTPException(404, "This show has no poster yet.")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "no-cache"})


@router.get("", summary="List shows")
def list_shows(db: Session = Depends(get_db)) -> list[ShowOut]:
    return [_out(db, r) for r in db.query(Show).order_by(Show.name).all()]


@router.post("/sync-all", summary="Sync every show that is not already syncing")
async def sync_all(db: Session = Depends(get_db)) -> ShowSyncAllOut:
    started: list[int] = []
    skipped: list[int] = []
    for (show_id,) in db.query(Show.id).order_by(Show.name):
        (started if show_sync.claim(show_id) else skipped).append(show_id)
    for show_id in started:
        spawn(show_sync.run_sync(show_id))
    return ShowSyncAllOut(started=started, skipped=skipped)


@router.post("", summary="Create a show", status_code=201)
def create_show(body: ShowCreate, db: Session = Depends(get_db)) -> ShowOut:
    name = _checked_name(body.name)
    override = _checked_folder(body.folder) if body.folder and body.folder.strip() else None
    folder = os.path.normpath(resolve_folder(db, name, override))
    _check_folder_free(db, folder)
    show = Show(name=name, folder=folder)
    db.add(show)
    _commit(db)
    return ShowOut.model_validate(show)


@router.get("/{show_id}", summary="Get one show")
def get_show(show_id: int, db: Session = Depends(get_db)) -> ShowOut:
    show = _get(db, show_id)
    show_health.refresh_missing(db, show, throttle=True)
    return _out(db, show, with_numbers=True)


@router.patch("/{show_id}", summary="Change a show")
def update_show(show_id: int, body: ShowUpdate, db: Session = Depends(get_db)) -> ShowOut:
    show = _get(db, show_id)
    if body.name is not None:
        show.name = _checked_name(body.name)
    folder = _checked_folder(body.folder) if body.folder is not None else show.folder
    if folder != show.folder:
        busy = (
            db.query(ShowVideo.id)
            .filter(
                ShowVideo.show_id == show.id,
                ShowVideo.state.in_([ShowVideoState.HELD, ShowVideoState.DOWNLOADING]),
            )
            .first()
        )
        if busy:
            raise HTTPException(
                409,
                "Approve or reject the held videos, and wait for downloads, before "
                "changing the folder",
            )
        _check_folder_free(db, folder, skip=show.id)
        show.folder = folder
    if body.episode_order is not None:
        show.episode_order = body.episode_order
    if body.write_metadata is not None:
        show.write_metadata = body.write_metadata
    if body.options is not None:
        show.options = body.options.model_dump_json()
    _commit(db)
    return ShowOut.model_validate(show)


def _probed(url: str, *, playlists: bool = True) -> show_listing.Probe:
    try:
        return show_listing.probe_url(url.strip(), playlists=playlists)
    except show_listing.ListingError as e:
        raise HTTPException(400, str(e)) from None


def _check_season_free(db: Session, show: Show, number: int, *, skip: int | None = None) -> None:
    if number in show_seasons.used_numbers(db, show, skip_source=skip):
        raise HTTPException(409, f"Season {number} is already in use in this show")


def _norm_url(url: str) -> str:
    p = urlsplit(url.strip())
    return urlunsplit((p.scheme.lower(), p.netloc.lower(), p.path.rstrip("/"), p.query, ""))


_ALREADY_VIDEO = show_video_source.ALREADY_VIDEO
_ALREADY_SOURCE = "This show already has that channel or playlist"


def _check_url_new(show: Show, url: str) -> None:
    same = next((s for s in show.sources if _norm_url(s.url) == _norm_url(url)), None)
    if same is not None:
        raise HTTPException(409, _ALREADY_VIDEO if same.kind == "video" else _ALREADY_SOURCE)


def _get_source(show: Show, source_id: int) -> ShowSource:
    source = next((s for s in show.sources if s.id == source_id), None)
    if source is None:
        raise HTTPException(404, "Source not found")
    return source


@router.post("/probe", summary="Look up a video, channel or playlist link")
def probe(body: ShowProbeBody) -> ShowProbeOut:
    found = _probed(body.url)
    return ShowProbeOut(
        kind=found.kind,
        id=found.id,
        title=found.title,
        playlists=[ShowPlaylistOut(id=p.id, title=p.title, url=p.url) for p in found.playlists],
        supports_sections=found.supports_sections,
    )


@router.post("/videos", summary="List the videos a link leads to")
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
    with _adding_sources(show_id):
        show = _get(db, show_id)
        _check_url_new(show, body.url)
        if body.season_rule in ("fixed", "cuts"):
            _check_season_free(db, show, body.season_number)
        found = _probed(body.url, playlists=False)
        if refusal := show_video_source.refusal(db, show, found, body.season_rule):
            raise HTTPException(*refusal)
        source = _new_source(body, found, max((s.position for s in show.sources), default=-1) + 1)
        show.sources.append(source)
        db.commit()
        return ShowSourceOut.model_validate(source)


_ADDING: dict[int, threading.Lock] = {}


@contextmanager
def _adding_sources(show_id: int):
    """One add at a time per show, so a second request sees the first one's sources."""
    with _ADDING.setdefault(show_id, threading.Lock()):
        yield


def _new_source(body: ShowSourceCreate, found: show_listing.Probe, position: int) -> ShowSource:
    if found.kind == "video":
        body = body.model_copy(update={"first_sync_mode": "all", "first_sync_value": None})
    return ShowSource(
        url=body.url.strip(),
        kind=found.kind,
        title=found.title,
        position=position,
        season_rule=body.season_rule,
        season_number=body.season_number,
        hold_for_review=body.hold_for_review,
        include_shorts=body.include_shorts and found.supports_sections,
        include_live=body.include_live and found.supports_sections,
        first_sync_mode=body.first_sync_mode,
        first_sync_value=body.first_sync_value,
    )


def _item_error(index: int, message: str) -> dict:
    return {"loc": ["body", "sources", index], "msg": message, "type": "value_error"}


@router.post(
    "/{show_id}/sources/bulk",
    summary="Add several sources to a show at once",
    status_code=201,
)
def add_sources_bulk(
    show_id: int, body: ShowSourcesBulkBody, db: Session = Depends(get_db)
) -> list[ShowSourceOut]:
    with _adding_sources(show_id):
        show = _get(db, show_id)
        taken = set(show_seasons.used_numbers(db, show))
        urls = {_norm_url(s.url): s.kind for s in show.sources}
        errors: list[dict] = []
        probes: dict[int, show_listing.Probe] = {}
        videos: set[str] = set()
        for i, item in enumerate(body.sources):
            key = _norm_url(item.url)
            if key in urls:
                text = _ALREADY_VIDEO if urls[key] == "video" else _ALREADY_SOURCE
                errors.append(_item_error(i, text))
                continue
            urls[key] = "new"
            if item.season_rule in ("fixed", "cuts"):
                if item.season_number in taken:
                    errors.append(_item_error(i, f"Season {item.season_number} is already in use"))
                    continue
                taken.add(item.season_number)
            try:
                found = show_listing.probe_url(item.url.strip(), playlists=False)
            except show_listing.ListingError as e:
                errors.append(_item_error(i, str(e)))
                continue
            refusal = show_video_source.refusal(db, show, found, item.season_rule)
            if refusal is None and found.kind == "video" and found.id in videos:
                refusal = (409, _ALREADY_VIDEO)
            videos.add(found.id)
            if refusal:
                errors.append(_item_error(i, refusal[1]))
            else:
                probes[i] = found
        if errors:
            raise HTTPException(422, errors)
        position = max((s.position for s in show.sources), default=-1) + 1
        created = [
            _new_source(item, probes[i], position + i) for i, item in enumerate(body.sources)
        ]
        show.sources.extend(created)
        db.commit()
        return [ShowSourceOut.model_validate(s) for s in created]


@router.patch("/{show_id}/sources/{source_id}", summary="Change a source")
def update_source(
    show_id: int, source_id: int, body: ShowSourceUpdate, db: Session = Depends(get_db)
) -> ShowSourceOut:
    show = _get(db, show_id)
    source = _get_source(show, source_id)
    changes = body.model_dump(exclude_unset=True, exclude_none=True)
    if source.kind == "video" and (
        changes.get("season_rule", "fixed") != "fixed"
        or changes.get("include_shorts")
        or changes.get("include_live")
    ):
        raise HTTPException(400, "A single video has only its season number to change")
    rule = changes.get("season_rule", source.season_rule)
    number = changes.get("season_number", source.season_number)
    owns_season = (
        db.query(ShowSeason.id).filter_by(show_id=show.id, key=f"source:{source.id}").first()
    )
    if number != source.season_number and owns_season:
        raise HTTPException(409, "This source's season already exists, so its number is fixed")
    claims = rule in ("fixed", "cuts")
    changed = number != source.season_number or source.season_rule not in ("fixed", "cuts")
    if claims and changed and not owns_season:
        _check_season_free(db, show, number, skip=source.id)
    for key, value in changes.items():
        setattr(source, key, value)
    db.commit()
    return ShowSourceOut.model_validate(source)


@router.get(
    "/{show_id}/sources/{source_id}/removal-preview",
    summary="Count what removing a source with its videos would delete",
)
def source_removal_preview(
    show_id: int, source_id: int, db: Session = Depends(get_db)
) -> ShowSourceRemovalPreview:
    show = _get(db, show_id)
    videos = show_health.source_videos(db, _get_source(show, source_id))
    files = sum(1 for v in videos if v.path and os.path.isfile(v.path))
    return ShowSourceRemovalPreview(videos=len(videos), files=files)


@router.get(
    "/{show_id}/sources/{source_id}/change-preview",
    summary="Count what turning Shorts or live streams on or off would do",
)
def source_change_preview(
    show_id: int,
    source_id: int,
    include_shorts: bool | None = None,
    include_live: bool | None = None,
    db: Session = Depends(get_db),
) -> ShowSourceChangePreview:
    """Read-only. Turning a kind on lists the source, which takes a moment, and counts the
    videos the next sync would fetch; turning it off counts the videos of that kind already in the
    show. A value equal to the source's current one is no change. Nothing is saved."""
    source = _get_source(_get(db, show_id), source_id)
    plan = show_source_change.prepare(db, source, {"shorts": include_shorts, "live": include_live})
    db.close()
    found = show_source_change.finish(plan)
    return ShowSourceChangePreview(
        shorts=_section_out(found.get("shorts")), live=_section_out(found.get("live"))
    )


def _section_out(change: show_source_change.SectionChange | None) -> ShowSectionChange | None:
    return ShowSectionChange(**vars(change)) if change else None


@router.delete(
    "/{show_id}/sources/{source_id}",
    summary="Remove a source, and its videos when asked",
    status_code=204,
)
def delete_source(
    show_id: int, source_id: int, delete_videos: bool = False, db: Session = Depends(get_db)
) -> None:
    show = _get(db, show_id)
    _refuse_while_syncing(show_id)
    source = _get_source(show, source_id)
    if delete_videos:
        try:
            show_move.delete_source_videos(db, show, source)
        except show_health.HealthError as e:
            raise HTTPException(e.status, str(e)) from None
        except OSError:
            raise HTTPException(
                500,
                "A file could not be removed. Videos already removed are gone; the rest and "
                "the source were kept. Check the show's folder, then remove the source again.",
            ) from None
    show.sources.remove(source)
    for i, s in enumerate(show.sources):
        s.position = i
    db.commit()


@router.post("/{show_id}/sync", summary="Look for new videos and file them", status_code=202)
async def start_sync(show_id: int, db: Session = Depends(get_db)) -> ShowSyncStarted:
    _get(db, show_id)
    if show_health.locked(show_id):
        raise HTTPException(409, "A move is running for this show. Try again when it is done.")
    if not show_sync.claim(show_id):
        raise HTTPException(409, "This show is already syncing")
    spawn(show_sync.run_sync(show_id))
    return ShowSyncStarted(started=True)


@router.post("/{show_id}/sync/cancel", summary="Stop the running sync of a show")
def cancel_sync(show_id: int, db: Session = Depends(get_db)) -> ShowSyncStarted:
    _get(db, show_id)
    show_sync.cancel_sync(show_id)
    return ShowSyncStarted(started=False)


@router.get("/{show_id}/stream", summary="Live progress of a show's sync")
async def sync_stream(show_id: int) -> StreamingResponse:
    with SessionLocal() as db:
        _get(db, show_id)

    async def gen():
        last = None
        idle = 0
        while True:
            snap = await asyncio.to_thread(show_sync.snapshot, show_id)
            payload = json.dumps(snap)
            if payload != last:
                yield f"data: {payload}\n\n"
                last = payload
                idle = 0
            else:
                idle += 1
            await asyncio.sleep(0.5 if snap["active"] else min(2.0 + idle * 0.5, 5.0))

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/{show_id}/videos", summary="List a show's episodes and their states")
def show_episodes(
    show_id: int, state: str | None = None, db: Session = Depends(get_db)
) -> list[ShowEpisodeOut]:
    show = _get(db, show_id)
    show_health.refresh_missing(db, show, throttle=True)
    titles = _season_titles(db, show)
    query = db.query(ShowVideo).filter(
        ShowVideo.show_id == show_id,
        ~((ShowVideo.state == ShowVideoState.SKIPPED) & ShowVideo.last_error.is_not(None)),
    )
    if state:
        query = query.filter(ShowVideo.state.in_(state.split(",")))
    rows = query.order_by(ShowVideo.season, ShowVideo.episode, ShowVideo.id).all()
    return [_episode_out(v, titles) for v in rows]


def _season_titles(db: Session, show: Show) -> dict[int, str | None]:
    rows = db.query(ShowSeason).filter_by(show_id=show.id)
    return {s.season: s.title for s in rows}


def _episode_out(v: ShowVideo, titles: dict[int, str | None]) -> ShowEpisodeOut:
    return ShowEpisodeOut(
        id=v.id,
        video_id=v.video_id,
        title=v.title,
        uploader=v.uploader,
        upload_date=v.upload_date,
        duration=v.duration,
        thumbnail_url=v.thumbnail_url,
        season=v.season,
        season_title=titles.get(v.season) if v.season is not None else None,
        episode=v.episode,
        state=v.state,
        source_id=v.source_id,
        last_error=v.last_error,
    )


def _held_video(db: Session, show_id: int, video_id: int) -> tuple[Show, ShowVideo]:
    show = _get(db, show_id)
    video = db.get(ShowVideo, video_id)
    if video is None or video.show_id != show_id:
        raise HTTPException(404, "Video not found")
    return show, video


def _review(db: Session, show: Show, video: ShowVideo, act) -> ShowEpisodeOut:
    try:
        act()
    except show_review.ReviewError as e:
        raise HTTPException(e.status, str(e)) from None
    except OSError:
        db.rollback()
        raise HTTPException(500, "The file could not be moved. Check the show's folder.") from None
    return _episode_out(video, _season_titles(db, show))


@router.post("/{show_id}/videos/{video_id}/approve", summary="File a held video")
def approve_video(
    show_id: int, video_id: int, body: ShowApproveBody, db: Session = Depends(get_db)
) -> ShowEpisodeOut:
    with _exclusive(show_id):
        show, video = _held_video(db, show_id, video_id)
        return _review(
            db,
            show,
            video,
            lambda: show_review.approve(db, show, video, season=body.season, episode=body.episode),
        )


@router.post("/{show_id}/videos/{video_id}/reject", summary="Delete a held video for good")
def reject_video(show_id: int, video_id: int, db: Session = Depends(get_db)) -> ShowEpisodeOut:
    with _exclusive(show_id):
        show, video = _held_video(db, show_id, video_id)
        return _review(db, show, video, lambda: show_review.reject(db, show, video))


def _guarded(db: Session, act) -> None:
    try:
        act()
    except show_health.HealthError as e:
        raise HTTPException(e.status, str(e)) from None
    except OSError:
        db.rollback()
        raise HTTPException(
            500, "The file could not be removed. Check the show's folder."
        ) from None


def _health(db: Session, show: Show, video: ShowVideo, act) -> ShowEpisodeOut:
    _guarded(db, act)
    return _episode_out(video, _season_titles(db, show))


@router.post("/{show_id}/videos/{video_id}/delete", summary="Delete a filed video's file")
def delete_video(show_id: int, video_id: int, db: Session = Depends(get_db)) -> ShowEpisodeOut:
    with _exclusive(show_id):
        show, video = _held_video(db, show_id, video_id)
        return _health(db, show, video, lambda: show_health.delete_video(db, show, video))


@router.post("/{show_id}/videos/{video_id}/redownload", summary="Fetch a missing video again")
def redownload_video(show_id: int, video_id: int, db: Session = Depends(get_db)) -> ShowEpisodeOut:
    with _exclusive(show_id):
        show, video = _held_video(db, show_id, video_id)
        return _health(db, show, video, lambda: show_health.redownload(db, show, video))


@router.post(
    "/{show_id}/videos/{video_id}/forget",
    summary="Drop a missing or deleted video's record",
    status_code=204,
)
def forget_video(show_id: int, video_id: int, db: Session = Depends(get_db)) -> None:
    with _exclusive(show_id):
        show, video = _held_video(db, show_id, video_id)
        _guarded(db, lambda: show_health.forget(db, show, video))


def _bulk(db: Session, show_id: int, body: ShowBulkBody, act) -> ShowBulkOut:
    with _exclusive(show_id):
        show = _get(db, show_id)
        done, skipped = show_health.bulk(db, show, body.video_ids, act)
    return ShowBulkOut(done=done, skipped=skipped)


@router.post("/{show_id}/bulk/forget", summary="Forget several videos at once")
def forget_videos(show_id: int, body: ShowBulkBody, db: Session = Depends(get_db)) -> ShowBulkOut:
    return _bulk(db, show_id, body, show_health.forget)


@router.post("/{show_id}/bulk/delete", summary="Delete several filed videos' files")
def delete_videos(show_id: int, body: ShowBulkBody, db: Session = Depends(get_db)) -> ShowBulkOut:
    return _bulk(db, show_id, body, show_health.delete_video)


@router.post("/{show_id}/bulk/redownload", summary="Fetch several missing videos again")
def redownload_videos(
    show_id: int, body: ShowBulkBody, db: Session = Depends(get_db)
) -> ShowBulkOut:
    return _bulk(db, show_id, body, show_health.redownload)


def _moved(db: Session, show_id: int, act) -> ShowMoveOut:
    show = _get(db, show_id)
    _refuse_while_syncing(show_id)
    try:
        r = act(show)
    except show_health.HealthError as e:
        raise HTTPException(e.status, str(e)) from None
    except OSError:
        raise HTTPException(
            500, "A file could not be moved, so nothing was changed. Check the show's folder."
        ) from None
    return ShowMoveOut(**vars(r))


@router.post("/{show_id}/videos/move", summary="Move filed videos to a new or existing season")
def move_videos(show_id: int, body: ShowMoveBody, db: Session = Depends(get_db)) -> ShowMoveOut:
    return _moved(
        db,
        show_id,
        lambda s: show_move.move_videos(db, s, body.video_ids, body.season, body.dry_run),
    )


@router.post(
    "/{show_id}/videos/cut", summary="Start a new season at a video and move the later ones too"
)
def cut_season(show_id: int, body: ShowCutBody, db: Session = Depends(get_db)) -> ShowMoveOut:
    return _moved(db, show_id, lambda s: show_move.cut_here(db, s, body.video_id, body.dry_run))


@router.post("/{show_id}/review/approve-all", summary="File every held video, or the ones given")
def approve_all(
    show_id: int, body: ShowApproveAllBody, db: Session = Depends(get_db)
) -> ShowApproveAllOut:
    with _exclusive(show_id):
        show = _get(db, show_id)
        approved, skipped = show_review.approve_all(db, show, body.video_ids)
    return ShowApproveAllOut(approved=approved, skipped=skipped)


@router.get(
    "/{show_id}/removal-preview",
    summary="Count what deleting a show with its files would remove",
)
def show_removal_preview(show_id: int, db: Session = Depends(get_db)) -> ShowRemovalPreview:
    show = _get(db, show_id)
    try:
        videos, files, stays = show_delete.preview(db, show)
    except show_health.HealthError as e:
        raise HTTPException(e.status, str(e)) from None
    return ShowRemovalPreview(videos=videos, files=files, folder_stays=stays)


@router.delete(
    "/{show_id}",
    summary="Delete a show, and its files when asked",
    status_code=204,
)
def delete_show(show_id: int, delete_files: bool = False, db: Session = Depends(get_db)) -> None:
    show = _get(db, show_id)
    _refuse_while_syncing(show_id)
    try:
        show_delete.delete_show(db, show, delete_files)
    except show_health.HealthError as e:
        raise HTTPException(e.status, str(e)) from None
    except OSError:
        raise HTTPException(
            500,
            "A file could not be removed. Videos already removed are gone; the show and the "
            "rest were kept. Check the show's folder, then delete the show again.",
        ) from None


@router.post("/{show_id}/reorder", summary="Set the order of episodes within and across seasons")
def reorder_show(
    show_id: int, body: ShowReorderBody, db: Session = Depends(get_db)
) -> ShowReorderOut:
    show = _get(db, show_id)
    _refuse_while_syncing(show_id)
    layout = [show_reorder.SeasonLayout(s.season, s.video_ids) for s in body.seasons]
    try:
        r = show_reorder.reorder(db, show, layout, body.remove_seasons, body.dry_run)
    except show_health.HealthError as e:
        raise HTTPException(e.status, str(e)) from None
    except OSError:
        raise HTTPException(
            500, "A file could not be moved, so nothing was changed. Check the show's folder."
        ) from None
    return ShowReorderOut(**vars(r))
