"""One sync of a show: list its sources, download what is new, file it."""

import asyncio
import json
import logging
import os
import shutil
import tempfile
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.download import Download, DownloadStatus
from app.models.settings import get_setting
from app.models.show import Show, ShowSource, ShowVideo, ShowVideoState
from app.services import (
    nfo,
    show_files,
    show_health,
    show_listing,
    show_options,
    show_pool,
    show_records,
)
from app.services.common import now
from app.services.downloader import cancel_download, run_download

logger = logging.getLogger(__name__)


@dataclass
class Run:
    video_ids: list[int] = field(default_factory=list)
    phase: str | None = None
    error: str | None = None
    cancelled: bool = False
    waiting: int = 0
    tasks: list[asyncio.Task] = field(default_factory=list)
    working: set[asyncio.Task | None] = field(default_factory=set)


_active: set[int] = set()
_runs: dict[int, Run] = {}
_locks: dict[int, asyncio.Lock] = {}


def sync_active(show_id: int) -> bool:
    return show_id in _active


def claim(show_id: int) -> bool:
    """Marks a sync as started; False when one is already active or a move holds the show."""
    if show_id in _active or show_health.locked(show_id):
        return False
    _active.add(show_id)
    return True


def _prepare_folder(db: Session, show: Show) -> str | None:
    """None when the folder is usable, else why the sync cannot go on."""
    has_records = db.query(ShowVideo.id).filter(ShowVideo.show_id == show.id).first() is not None
    if os.path.isdir(show.folder):
        if has_records and not show_health.folder_usable(show.folder):
            return "The show's folder is empty. Check that its drive is connected, then sync again."
        return None
    parent = os.path.dirname(show.folder.rstrip("/"))
    if not has_records and os.path.isdir(parent):
        os.mkdir(show.folder)
        return None
    # One missing level (the base folder) is made, but only under a folder with content, so an
    # unmounted drive's empty mount point is never filled.
    if not has_records and show_health.folder_usable(os.path.dirname(parent)):
        os.makedirs(show.folder)
        return None
    return "The show's folder is missing. Check that its drive is connected, then sync again."


async def _list_sources(sources: list[ShowSource], run: Run) -> tuple[dict, set[int]]:
    listings: dict[int, list] = {}
    for s in sources:
        try:
            listings[s.id] = await asyncio.to_thread(
                show_listing.list_entries, s.url, shorts=s.include_shorts, live=s.include_live
            )
        except show_listing.ListingError as e:
            run.error = f"{s.title or s.url}: {e}"
    return listings, set(listings)


def _create_rows(db: Session, show: Show, planned, skipped, staging: str) -> list[ShowVideo]:
    existing = {v.video_id: v for v in db.query(ShowVideo).filter_by(show_id=show.id)}
    sources = {s.id: s for s in show.sources}
    options = json.dumps(show_options.download_options(show))
    created: list[ShowVideo] = []
    for p, state in [(p, ShowVideoState.SKIPPED) for p in skipped] + [
        (p, ShowVideoState.DOWNLOADING) for p in planned
    ]:
        e = p.entry
        row = existing.get(e.video_id)
        if row is None:
            row = ShowVideo(show_id=show.id, video_id=e.video_id)
            db.add(row)
        row.source_id, row.title, row.uploader = p.source_id, e.title or "", e.uploader
        row.duration, row.thumbnail_url, row.section = e.duration, e.thumbnail, e.section
        row.state = state
        if state == ShowVideoState.DOWNLOADING:
            download = Download(
                url=e.url,
                title=e.title,
                uploader=e.uploader,
                thumbnail_url=e.thumbnail,
                duration=e.duration,
                status=DownloadStatus.PENDING,
                output_dir=staging,
                source_url=sources[p.source_id].url,
                options=options,
                show_id=show.id,
            )
            db.add(download)
            db.flush()
            row.download_id = download.id
            created.append(row)
    db.flush()
    return created


_GONE_FOR_GOOD = (
    (("private video", "this video is private"), "The video is private."),
    (("members-only", "members only", "join this channel"), "The video is for members only."),
    (
        ("account associated with this video has been terminated", "account has been terminated"),
        "The channel's account was terminated.",
    ),
    (("has been removed", "removed by the uploader"), "The video was removed."),
    (("video unavailable", "no longer available"), "The video is unavailable."),
)


# Geo-blocks read "Video unavailable" too, yet clear after a region or VPN change.
_MAY_CLEAR = ("country", "region", "location", "geo")


def permanent_reason(error: str | None) -> str | None:
    """Why a download error means the video can never be had, or None for a passing failure.
    Only yt-dlp's ERROR lines count, as its warnings say nothing about the video."""
    lines = (ln.lower() for ln in (error or "").splitlines() if ln.lstrip().startswith("ERROR"))
    text = " ".join(lines)
    if any(w in text for w in _MAY_CLEAR):
        return None
    for patterns, reason in _GONE_FOR_GOOD:
        if any(p in text for p in patterns):
            return reason
    return None


def _collect(db: Session, videos: list[ShowVideo]) -> list[tuple[ShowVideo, str]]:
    """The videos whose download finished with a file; the rest become failed, or skipped
    for good when the video can no longer be had."""
    done = []
    for v in videos:
        d = db.get(Download, v.download_id) if v.download_id else None
        if (
            d
            and d.status == DownloadStatus.COMPLETED
            and d.output_path
            and os.path.isfile(d.output_path)
        ):
            done.append((v, d.output_path))
        elif reason := permanent_reason(d.error if d else None):
            v.state, v.last_error = ShowVideoState.SKIPPED, reason
            v.season = v.episode = None
        else:
            v.state, v.last_error = ShowVideoState.FAILED, "The download did not finish."
    return done


def _file_all(db: Session, show: Show, done: list[tuple[ShowVideo, str]]) -> None:
    for v, path in done:
        v.upload_date = nfo.probe_date_and_plot(path)[0] or v.upload_date
    show_records.assign(db, show, [v for v, _ in done])
    db.commit()
    holding = {s.id for s in show.sources if s.hold_for_review}
    for v, path in done:
        if v.source_id in holding:
            v.path, v.state = path, ShowVideoState.HELD
            db.commit()
            continue
        try:
            show_files.file_video(db, show, v, path)
            v.state, v.last_error = ShowVideoState.FILED, None
        except OSError:
            logger.exception("show %s: could not file %s", show.id, v.video_id)
            v.state = ShowVideoState.FAILED
            v.last_error = "The file could not be moved into the show folder."
        db.commit()


def _finish(show_id: int, video_ids: list[int]) -> None:
    """Files the finished downloads. Blocking, so it runs in a thread with its own session."""
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is None:
            return
        videos = [db.get(ShowVideo, i) for i in video_ids]
        done = _collect(db, [v for v in videos if v is not None])
        db.commit()
        _file_all(db, show, done)
        show.last_synced_at = now()
        db.commit()


def _sweep_staging(show_folder: str, held_paths: list[str]) -> None:
    """Removes staging folders an earlier sync left behind, except ones holding a held video."""
    pending = os.path.join(show_folder, ".pending")
    if not os.path.isdir(pending):
        return
    held = [os.path.realpath(p) for p in held_paths]
    for name in os.listdir(pending):
        folder = os.path.join(pending, name)
        if not (name.startswith("sync-") and os.path.isdir(folder)):
            continue
        root = os.path.realpath(folder) + os.sep
        if not any(p.startswith(root) for p in held):
            shutil.rmtree(folder, ignore_errors=True)


def _prune_downloads(db: Session, show_id: int) -> None:
    """Drops the hidden download rows of videos that are no longer in flight."""
    finished = db.query(ShowVideo).filter(
        ShowVideo.show_id == show_id,
        ShowVideo.download_id.is_not(None),
        ShowVideo.state.not_in([ShowVideoState.DOWNLOADING, ShowVideoState.HELD]),
    )
    ids = [v.download_id for v in finished]
    for v in finished:
        v.download_id = None
    db.query(Download).filter(Download.id.in_(ids)).delete(synchronize_session=False)
    db.commit()


def _refresh_missing(show_id: int) -> None:
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is not None:
            show_health.refresh_missing(db, show)


async def _paced_download(run: Run, pacing, download_id: int, max_concurrent: int) -> None:
    task = asyncio.current_task()

    def waiting(n: int) -> None:
        run.waiting += n

    await show_pool.run_paced(
        pacing,
        lambda: run_download(download_id, max_concurrent),
        cancelled=lambda: run.cancelled,
        waiting=waiting,
        started=lambda: run.working.add(task),
        finished=lambda: run.working.discard(task),
    )


async def _sync(show_id: int, run: Run) -> None:
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is None:
            return
        problem = _prepare_folder(db, show)
        if problem:
            run.error = problem
            return
        held = db.query(ShowVideo.path).filter(
            ShowVideo.show_id == show_id,
            ShowVideo.state == ShowVideoState.HELD,
            ShowVideo.path.is_not(None),
        )
        _sweep_staging(show.folder, [p for (p,) in held])
        _prune_downloads(db, show_id)
        db.expunge_all()
    await asyncio.to_thread(_refresh_missing, show_id)
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is None:
            return
        sources = list(show.sources)
        known = {
            vid
            for (vid,) in db.query(ShowVideo.video_id).filter(
                ShowVideo.show_id == show_id, ShowVideo.state != ShowVideoState.FAILED
            )
        }
        max_concurrent = int(get_setting(db, "max_concurrent_downloads", "2"))
        pacing = show_pool.read_pacing(db)
        db.expunge_all()
    run.phase = "listing"
    listings, listed = await _list_sources(sources, run)
    if run.cancelled:
        return
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is None:
            return
        listed_sources = [s for s in show.sources if s.id in listed]
        planned = show_records.plan_new(listed_sources, listings, known, True)
        skipped = show_records.plan_skipped(listed_sources, listings, known, True)
        staging = tempfile.mkdtemp(prefix="sync-", dir=show_files.pending_dir(show.folder))
        videos = _create_rows(db, show, planned, skipped, staging)
        for s in listed_sources:
            if s.first_synced_at is None:
                s.first_synced_at = now()
        db.commit()
        run.video_ids = [v.id for v in videos]
        download_ids = [v.download_id for v in videos if v.download_id]
    try:
        run.phase = "downloading"
        show_pool.pool.set_limit(pacing.slots)
        run.tasks = [
            asyncio.ensure_future(_paced_download(run, pacing, i, max_concurrent))
            for i in download_ids
        ]
        results = await asyncio.gather(*run.tasks, return_exceptions=True)
        for r in results:
            if isinstance(r, Exception):
                logger.error("show %s: a download raised", show_id, exc_info=r)
        run.phase = "filing"
        await asyncio.to_thread(_finish, show_id, run.video_ids)
    finally:
        try:
            os.rmdir(staging)
        except OSError:
            pass


async def run_sync(show_id: int) -> None:
    lock = _locks.setdefault(show_id, asyncio.Lock())
    async with lock:
        _active.add(show_id)
        run = _runs[show_id] = Run()
        finished = False
        try:
            await _sync(show_id, run)
            finished = True
        finally:
            if not finished:
                logger.error("show %s: sync stopped unexpectedly", show_id)
                run.error = run.error or "The sync stopped because of an unexpected error."
                _fail_unfinished(show_id)
            run.phase = None
            _active.discard(show_id)


def _fail_unfinished(show_id: int) -> None:
    with SessionLocal() as db:
        db.query(ShowVideo).filter(
            ShowVideo.show_id == show_id, ShowVideo.state == ShowVideoState.DOWNLOADING
        ).update({"state": ShowVideoState.FAILED, "last_error": "The sync stopped unexpectedly."})
        db.commit()


def cancel_sync(show_id: int) -> None:
    run = _runs.get(show_id)
    if run is None or show_id not in _active:
        return
    run.cancelled = True
    for task in run.tasks:
        if task not in run.working:
            task.cancel()
    with SessionLocal() as db:
        ids = [
            i
            for (i,) in db.query(ShowVideo.download_id).filter(
                ShowVideo.id.in_(run.video_ids), ShowVideo.state == ShowVideoState.DOWNLOADING
            )
            if i
        ]
    for i in ids:
        cancel_download(i)


def reap_orphans() -> None:
    with SessionLocal() as db:
        db.query(ShowVideo).filter(ShowVideo.state == ShowVideoState.DOWNLOADING).update(
            {"state": ShowVideoState.FAILED, "last_error": "The app restarted during the download."}
        )
        db.commit()


def snapshot(show_id: int) -> dict:
    """What the show page's progress strip shows."""
    run = _runs.get(show_id) or Run()
    videos = []
    done = 0
    finished = (DownloadStatus.COMPLETED, DownloadStatus.FAILED, DownloadStatus.CANCELLED)
    with SessionLocal() as db:
        for v in db.query(ShowVideo).filter(ShowVideo.id.in_(run.video_ids)).all():
            d = db.get(Download, v.download_id) if v.download_id else None
            if d is not None and d.status in finished:
                done += 1
            elif d is None and v.state != ShowVideoState.DOWNLOADING:
                done += 1
            elif d is not None and d.status == DownloadStatus.RUNNING:
                videos.append(
                    {
                        "id": v.id,
                        "title": v.title,
                        "progress": d.progress or 0.0,
                        "speed": d.speed,
                        "eta": d.eta,
                    }
                )
    return {
        "active": show_id in _active,
        "phase": run.phase,
        "error": run.error,
        "total": len(run.video_ids),
        "done": done,
        "waiting": run.waiting,
        "queued": max(len(run.video_ids) - done - len(videos), 0),
        "videos": videos,
    }
