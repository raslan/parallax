"""One sync of a show: list its sources, download what is new, file it."""

import asyncio
import json
import logging
import os
import tempfile
from collections.abc import Callable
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
    show_staging,
    show_sync_report,
)
from app.services.common import now
from app.services.download_common import is_rate_limited
from app.services.downloader import cancel_download, run_download

logger = logging.getLogger(__name__)


@dataclass
class Run:
    video_ids: list[int] = field(default_factory=list)
    phase: str | None = None
    errors: list[str] = field(default_factory=list)
    cancelled: bool = False
    limited_by: str | None = None  # the site that refused the connection
    waiting: int = 0
    tasks: list[asyncio.Task] = field(default_factory=list)
    working: dict[asyncio.Task | None, int] = field(default_factory=dict)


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
    # A move holds the show, then looks for a sync, so one of the two always sees the other.
    if show_health.locked(show_id):
        _active.discard(show_id)
        return False
    return True


def _prepare_folder(db: Session, show: Show) -> str | None:
    """None when the folder is usable, else why the sync cannot go on."""
    if show.pending_move and not os.path.isdir(show.folder):
        return "A move of this show is unfinished. Connect its drive and restart Parallax."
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


async def _list_sources(sources: list[ShowSource], run: Run) -> dict[int, list]:
    listings: dict[int, list] = {}
    for s in sources:
        try:
            listings[s.id] = await asyncio.to_thread(
                show_listing.list_entries, s.url, shorts=s.include_shorts, live=s.include_live
            )
        except show_listing.ListingError as e:
            run.errors.append(f"{s.title or s.url}: {e}")
        except Exception:
            logger.exception("show source %s: could not be listed", s.id)
            run.errors.append(f"{s.title or s.url}: it could not be listed. The log says why.")
    return listings


def _describe(row: ShowVideo, p: show_records.Planned) -> None:
    e = p.entry
    row.source_id, row.title, row.uploader = p.source_id, e.title or "", e.uploader
    row.duration, row.thumbnail_url, row.section = e.duration, e.thumbnail, e.section


def _queue_download(
    db: Session, show: Show, row: ShowVideo, p: show_records.Planned, staging: str, options: str
) -> None:
    e = p.entry
    download = Download(
        url=e.url,
        title=e.title,
        uploader=e.uploader,
        thumbnail_url=e.thumbnail,
        duration=e.duration,
        status=DownloadStatus.PENDING,
        output_dir=staging,
        source_url=next(s.url for s in show.sources if s.id == p.source_id),
        options=options,
        show_id=show.id,
    )
    db.add(download)
    db.flush()
    row.download_id, row.path = download.id, None


def _create_rows(db: Session, show: Show, planned, skipped, staging: str) -> list[ShowVideo]:
    """The batch of this sync in listing order, with the finished downloads an earlier one
    left. Those are not downloaded again."""
    existing = {v.video_id: v for v in db.query(ShowVideo).filter_by(show_id=show.id)}
    finished = show_staging.unfiled(db, show.id)
    left = {v.id: v for v in existing.values() if v.id in finished}
    options = json.dumps(show_options.download_options(show))
    for p in skipped:
        row = existing.get(p.entry.video_id) or ShowVideo(
            show_id=show.id, video_id=p.entry.video_id
        )
        if row.id not in left:
            db.add(row)
            _describe(row, p)
            row.state = ShowVideoState.SKIPPED
    batch: list[ShowVideo] = []
    for p in planned:
        row = existing.get(p.entry.video_id) or ShowVideo(
            show_id=show.id, video_id=p.entry.video_id
        )
        db.add(row)
        _describe(row, p)
        if left.pop(row.id, None) is None:
            _queue_download(db, show, row, p, staging, options)
        batch.append(row)
    # No longer listed, so older than what is: a channel lists newest first, a playlist last.
    channels = {s.id for s in show.sources if s.kind == "channel"}
    older = [left[i] for i in sorted(left)]
    batch = [v for v in older if v.source_id not in channels] + batch
    batch += [v for v in older if v.source_id in channels]
    for row in batch:
        row.state, row.last_error = ShowVideoState.DOWNLOADING, None
    db.flush()
    return batch


def _settle(db: Session, v: ShowVideo, stopped: str = show_sync_report.STOPPED) -> None:
    """Records a download that gave no file as failed with its reason, or as skipped for good
    when the video can no longer be had. One with a file stays, to be filed with the rest.
    `stopped` is the reason for one that was never started."""
    if v.state != ShowVideoState.DOWNLOADING or show_staging.finished_file(db, v):
        return
    d = db.get(Download, v.download_id) if v.download_id else None
    if d and d.status == DownloadStatus.PENDING:
        d.status = DownloadStatus.CANCELLED
    if reason := show_sync_report.permanent_reason(d.error if d else None):
        v.state, v.last_error = ShowVideoState.SKIPPED, reason
        v.season = v.episode = None
        return
    v.state = ShowVideoState.FAILED
    if d and d.status == DownloadStatus.CANCELLED:
        v.last_error = stopped
    elif d and is_rate_limited(d.error):
        v.last_error = show_sync_report.LIMITED
    elif d and d.status == DownloadStatus.COMPLETED:
        v.last_error = "The download finished, but its file is gone."
    else:
        v.last_error = show_sync_report.failure_reason(d.error if d else None)


def _settle_one(video_id: int) -> str | None:
    """Returns the site's name when it refused the connection."""
    with SessionLocal() as db:
        v = db.get(ShowVideo, video_id)
        if v is None:
            return None
        _settle(db, v)
        db.commit()
        d = db.get(Download, v.download_id) if v.download_id else None
        if d is None or v.last_error != show_sync_report.LIMITED:
            return None
        return show_sync_report.site_name(d.url)


def _settle_unfinished(reason: str, show_id: int | None = None) -> None:
    """Nothing is downloading any more: what has a file is kept for the next sync."""
    with SessionLocal() as db:
        rows = db.query(ShowVideo).filter(ShowVideo.state == ShowVideoState.DOWNLOADING)
        if show_id is not None:
            rows = rows.filter(ShowVideo.show_id == show_id)
        for v in rows.all():
            kept = show_staging.finished_file(db, v) is not None
            v.state = ShowVideoState.FAILED
            v.last_error = f"{reason} {show_sync_report.KEPT}" if kept else reason
            d = db.get(Download, v.download_id) if v.download_id else None
            if d and d.status == DownloadStatus.PENDING:
                d.status = DownloadStatus.CANCELLED
        db.commit()


def _alone(db: Session, video_id: int, act: Callable[[ShowVideo], None]) -> bool:
    """Does one step for one video. A failure is that video's alone, and its file is kept."""
    try:
        video = db.get(ShowVideo, video_id)
        if video is None:
            return False
        act(video)
        db.commit()
        return True
    except Exception as e:
        logger.exception("show video %s: could not be filed", video_id)
        db.rollback()
        if video := db.get(ShowVideo, video_id):
            video.state, video.last_error = ShowVideoState.FAILED, show_sync_report.filing_reason(e)
            if video.path and not os.path.isfile(video.path):
                video.path = None
            db.commit()
        return False


def _file_all(db: Session, show: Show, files: dict[int, str]) -> None:
    def date(v: ShowVideo) -> None:
        v.upload_date = nfo.probe_date_and_plot(files[v.id])[0] or v.upload_date

    def note_target(v: ShowVideo, final: str) -> None:
        v.path = final
        db.commit()

    def place(v: ShowVideo) -> None:
        path = files[v.id]
        if v.source_id in holding and path != v.path:
            v.path, v.state = path, ShowVideoState.HELD
            return
        show_files.file_video(db, show, v, path, placing=lambda final: note_target(v, final))
        v.state, v.last_error = ShowVideoState.FILED, None

    holding = {s.id for s in show.sources if s.hold_for_review}
    ids = [i for i in files if _alone(db, i, date)]
    batch = [v for i in ids if (v := db.get(ShowVideo, i)) is not None]
    order = [v.id for v in show_records.unnumbered(show, batch)]
    lost = {i for i in order if not _alone(db, i, lambda v: show_records.number(db, show, v))}
    for i in ids:
        if i not in lost:
            _alone(db, i, place)


def _finish(show_id: int, video_ids: list[int], stopped: str) -> None:
    """Files the finished downloads. Blocking, so it runs in a thread with its own session."""
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is None:
            return
        files: dict[int, str] = {}
        for v in (db.get(ShowVideo, i) for i in video_ids):
            if v is None or v.state != ShowVideoState.DOWNLOADING:
                continue
            _settle(db, v, stopped)
            if path := show_staging.finished_file(db, v):
                files[v.id] = path
        db.commit()
        _file_all(db, show, files)
        show.last_synced_at = now()
        db.commit()


def _refresh_missing(show_id: int) -> None:
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is not None:
            show_health.refresh_missing(db, show)


def _pause(run: Run, site: str) -> None:
    """Starts no more videos, as each try makes a limit last longer. Running ones may finish."""
    if run.limited_by:
        return
    run.limited_by = site
    for task in run.tasks:
        if task not in run.working and task is not asyncio.current_task():
            task.cancel()


async def _paced_download(run: Run, pacing, video_id: int, download_id: int, limit: int) -> None:
    task = asyncio.current_task()

    def waiting(n: int) -> None:
        run.waiting += n

    def started() -> None:
        run.working[task] = download_id

    def finished() -> None:
        run.working.pop(task, None)

    async def download() -> None:
        try:
            await run_download(download_id, limit)
        finally:
            finished()
        if site := await asyncio.to_thread(_settle_one, video_id):
            _pause(run, site)

    await show_pool.run_paced(
        pacing,
        download,
        cancelled=lambda: run.cancelled or run.limited_by is not None,
        waiting=waiting,
        started=started,
        finished=finished,
    )


@dataclass
class _Plan:
    sources: list[ShowSource]
    known: set[str]
    limit: int
    pacing: show_pool.Pacing


def _tidy_up(show_id: int) -> str | None:
    """Clears what an earlier sync left. Returns why this one cannot go on, if it cannot."""
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is None:
            return None
        if problem := _prepare_folder(db, show):
            return problem
        show_staging.sweep(db, show_id, show.folder)
        show_staging.prune_downloads(db, show_id)
    return None


def _plan(show_id: int) -> _Plan | None:
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is None:
            return None
        sources = list(show.sources)
        known = {
            vid
            for (vid,) in db.query(ShowVideo.video_id).filter(
                ShowVideo.show_id == show_id, ShowVideo.state != ShowVideoState.FAILED
            )
        }
        plan = _Plan(
            sources,
            known,
            int(get_setting(db, "max_concurrent_downloads", "2")),
            show_pool.read_pacing(db),
        )
        db.expunge_all()
        return plan


def _start_batch(
    show_id: int, run: Run, listings: dict, known: set[str]
) -> tuple[str, list[tuple[int, int]]] | None:
    """Writes the batch's records. Returns its staging folder and the downloads to run."""
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is None:
            return None
        listed = [s for s in show.sources if s.id in listings]
        planned = show_records.plan_new(listed, listings, known, True)
        skipped = show_records.plan_skipped(listed, listings, known, True)
        staging = tempfile.mkdtemp(prefix="sync-", dir=show_files.pending_dir(show.folder))
        videos = _create_rows(db, show, planned, skipped, staging)
        for s in listed:
            if s.first_synced_at is None:
                s.first_synced_at = now()
        show_sync_report.open_summary(show, [v.id for v in videos])
        db.commit()
        run.video_ids = [v.id for v in videos]
        todo = db.query(ShowVideo.id, Download.id).join(
            Download, Download.id == ShowVideo.download_id
        )
        pending = {
            v: d
            for v, d in todo.filter(
                ShowVideo.show_id == show_id, Download.status == DownloadStatus.PENDING
            )
        }
        return staging, [(i, pending[i]) for i in run.video_ids if i in pending]


async def _sync(show_id: int, run: Run) -> None:
    _settle_unfinished("An earlier sync stopped unexpectedly.", show_id)
    if problem := _tidy_up(show_id):
        run.errors.append(problem)
        return
    await asyncio.to_thread(_refresh_missing, show_id)
    plan = _plan(show_id)
    if plan is None:
        return
    run.phase = "listing"
    listings = await _list_sources(plan.sources, run)
    if run.cancelled:
        return
    started = _start_batch(show_id, run, listings, plan.known)
    if started is None:
        return
    staging, todo = started
    try:
        run.phase = "downloading"
        show_pool.pool.set_limit(plan.pacing.slots)
        run.tasks = [
            asyncio.ensure_future(_paced_download(run, plan.pacing, v, d, plan.limit))
            for v, d in todo
        ]
        results = await asyncio.gather(*run.tasks, return_exceptions=True)
        for r in results:
            if isinstance(r, Exception):
                logger.error("show %s: a download raised", show_id, exc_info=r)
        run.phase = "filing"
        stopped = show_sync_report.LIMITED if run.limited_by else show_sync_report.STOPPED
        await asyncio.to_thread(_finish, show_id, run.video_ids, stopped)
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
            try:
                if not finished:
                    logger.error("show %s: sync stopped unexpectedly", show_id)
                    run.errors.append("The sync stopped because of an unexpected error.")
                    _settle_unfinished("The sync stopped unexpectedly.", show_id)
                _close_summary(show_id, run)
            finally:
                run.phase = None
                _active.discard(show_id)


def _close_summary(show_id: int, run: Run) -> None:
    with SessionLocal() as db:
        show = db.get(Show, show_id)
        if show is not None:
            show_sync_report.close_summary(
                db, show, run.video_ids, run.errors, run.cancelled, run.limited_by
            )
            db.commit()


def cancel_sync(show_id: int) -> None:
    run = _runs.get(show_id)
    if run is None or show_id not in _active:
        return
    run.cancelled = True
    working = dict(run.working)
    for task in run.tasks:
        if task not in working:
            task.cancel()
    # Only what is running: a mark on any other id would stop a later download that reuses it.
    for download_id in working.values():
        cancel_download(download_id)


def reap_orphans() -> None:
    reason = "Parallax restarted during the sync."
    with SessionLocal() as db:
        cut_short = [
            (show.id, ids)
            for show in db.query(Show)
            if (ids := show_sync_report.interrupted(show)) is not None
        ]
    _settle_unfinished(reason)
    with SessionLocal() as db:
        for show_id, ids in cut_short:
            if show := db.get(Show, show_id):
                show_sync_report.close_summary(db, show, ids, [reason])
        db.commit()


def snapshot(show_id: int) -> dict:
    """What the show page's progress strip shows."""
    run = _runs.get(show_id) or Run()
    with SessionLocal() as db:
        queue, videos = show_sync_report.queue(db, run.video_ids)
        summary = show_sync_report.summary(db, show_id)
    queued = sum(1 for v in queue if v["state"] == "waiting")
    return {
        "active": show_id in _active,
        "phase": run.phase,
        "error": "\n".join(run.errors) or None,
        "errors": run.errors,
        "total": len(run.video_ids),
        "done": len(run.video_ids) - queued - len(videos),
        "waiting": run.waiting,
        "limited_by": run.limited_by,
        "queued": queued,
        "videos": videos,
        "queue": queue,
        "summary": summary,
    }
