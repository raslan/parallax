import asyncio
import json
import os
import urllib.parse
import urllib.request

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.utils import player_file_response
from app.database import SessionLocal, get_db
from app.models.download import Download, DownloadStatus
from app.models.settings import get_setting
from app.services import tool_updates
from app.services.common import spawn
from app.services.downloader import (
    _cleanup_part_files,
    cancel_download,
    output_stem,
    resolve_collision_suffix,
    retry_options,
    run_download,
    sanitize_collision_name,
)
from app.services.observatory_data import letting_go
from app.services.playlist_probe import (
    FOLDER_KEY,
    ProbeError,
    fetch_playlist_info,
    folder_kind,
    unique_playlist_dir,
)
from app.services.ytdlp import get_ytdlp_info, list_impersonate_targets

router = APIRouter(prefix="/downloads", tags=["downloads"])


class DownloadRequest(BaseModel):
    urls: list[str]
    output_dir: str | None = None
    audio_only: bool = False
    quality: str = "best"
    codec: str = "auto"  # video: auto/h264/hevc/av1/vp9; audio: mp3/m4a/opus
    trim_start: str | None = None
    trim_end: str | None = None
    download_subs: bool = False
    sub_langs: str = "en"
    extra_args: str = ""
    impersonate: str | None = None
    concurrent_fragments: int = 4  # parallel fragment downloads per file (1-64)
    referer: str = ""
    throttled_rate: str = ""  # re-extract if speed drops below this (e.g. "100K")
    cookies: str = ""
    group_by_uploader: bool = False
    embed_metadata: bool = True
    embed_chapters: bool = True
    unmask_segments: bool = False


def visible_downloads(db: Session):
    """Downloads the Downloads page lists: a show's own downloads belong to its page."""
    return db.query(Download).filter(Download.show_id.is_(None))


def _serialize(d: Download) -> dict:
    return {
        "id": d.id,
        "url": d.url,
        "title": d.title,
        "uploader": d.uploader,
        "thumbnail_url": d.thumbnail_url,
        "duration": d.duration,
        "status": d.status,
        "progress": d.progress,
        "speed": d.speed,
        "eta": d.eta,
        "error": d.error,
        "output_path": d.output_path,
        "output_dir": d.output_dir,
        "options": d.options,
        "source_url": d.source_url,
        "playlist_id": d.playlist_id,
        "playlist_title": d.playlist_title,
        "created_at": d.created_at.isoformat() if d.created_at else None,
        "started_at": d.started_at.isoformat() if d.started_at else None,
        "finished_at": d.finished_at.isoformat() if d.finished_at else None,
    }


def _queued_folder(db: Session, info: dict) -> str | None:
    """The folder this playlist or channel was queued into before."""
    query = db.query(Download).filter(Download.playlist_id.in_(info["playlist_ids"]))
    if info["is_channel"]:
        # Older rows hold one tab in a folder of its own ("Name - Videos").
        prefix = f"{info['playlist_title']} - "
        query = query.filter(~Download.playlist_title.startswith(prefix, autoescape=True))
    existing = query.first()
    return existing.output_dir if existing else None


def _names_on_disk(folder: str) -> set[str]:
    try:
        names = os.listdir(folder)
    except OSError:
        return set()
    return {sanitize_collision_name(n) for n in names if not n.endswith((".part", ".ytdl"))}


def _name_suffixes(claims: set[str], titles: list[str | None]) -> list[str | None]:
    """The ` (N)` each title needs, claiming the names as it goes. Slow for a big channel."""
    suffixes: list[str | None] = []
    for title in titles:
        suffix = resolve_collision_suffix(claims, title) if title else None
        if title:
            claims.add(sanitize_collision_name(f"{title}{suffix}") + ".")
        suffixes.append(suffix)
    return suffixes


def _is_audio(options_json: str | None) -> bool:
    try:
        return bool(json.loads(options_json or "{}").get("audio_only"))
    except ValueError:
        return False


def _new_in_channel(
    rows: list, entries: list[dict], folder: str, audio_only: bool
) -> tuple[list[dict], set[str]]:
    """The entries a channel's folder does not have yet, and the names already taken in it.

    *rows* are the folder's queued, running and completed downloads. A video is known by its link,
    because a channel can use one title for many videos. Its sound alone is a separate download.
    """
    names = _names_on_disk(folder)

    def on_disk(title: str | None) -> bool:
        return bool(title and resolve_collision_suffix(names, title))

    had: set[str] = set()
    queued: set[str] = set()
    whole_tabs = False  # rows of older versions hold a whole tab, so only titles tell what it got
    for row in rows:
        stem = output_stem(row)
        waiting = row.status != DownloadStatus.COMPLETED
        if waiting and stem:
            queued.add(sanitize_collision_name(stem) + ".")
        if _is_audio(row.options) != audio_only:
            continue
        if waiting:
            had.add(row.url)
            continue
        whole_tabs = whole_tabs or folder_kind(row.url) == "channel"
        if (row.output_path and os.path.isfile(row.output_path)) or on_disk(stem):
            had.add(row.url)

    new = []
    for entry in entries:
        if entry["url"] in had or (whole_tabs and on_disk(entry.get("title"))):
            continue
        had.add(entry["url"])
        new.append(entry)
    return new, names | queued


def _folder_rows(db: Session, folder: str) -> list:
    kept = (DownloadStatus.PENDING, DownloadStatus.RUNNING, DownloadStatus.COMPLETED)
    return (
        db.query(
            Download.url, Download.title, Download.options, Download.status, Download.output_path
        )
        .filter(Download.output_dir == folder, Download.status.in_(kept))
        .all()
    )


@router.post("")
async def enqueue_downloads(req: DownloadRequest, db: Session = Depends(get_db)):
    output_dir = req.output_dir
    if not output_dir:
        output_dir = get_setting(db, "download_dir", "/downloads")
    max_concurrent = int(get_setting(db, "max_concurrent_downloads", "2"))

    options = {
        "audio_only": req.audio_only,
        "quality": req.quality,
        "codec": req.codec,
        "trim_start": req.trim_start,
        "trim_end": req.trim_end,
        "download_subs": req.download_subs,
        "sub_langs": req.sub_langs,
        "extra_args": req.extra_args,
        "impersonate": req.impersonate,
        "concurrent_fragments": req.concurrent_fragments,
        "referer": req.referer,
        "throttled_rate": req.throttled_rate,
        "cookies": req.cookies,
        "group_by_uploader": req.group_by_uploader,
        "embed_metadata": req.embed_metadata,
        "embed_chapters": req.embed_chapters,
        "unmask_segments": req.unmask_segments,
    }

    created_ids: list[int] = []

    # A bare stream playlist (the segment fix) is never a video-site playlist, so the
    # playlist probe, a whole extra yt-dlp run, is skipped.
    probe_playlists = not req.unmask_segments

    async def probe(url: str) -> dict | ProbeError | None:
        if not probe_playlists:
            return None
        try:
            return await asyncio.to_thread(fetch_playlist_info, url)
        except ProbeError as exc:
            return exc

    db.close()  # reading a big channel takes minutes: hold no connection over it
    playlist_results = await asyncio.gather(*[probe(url) for url in req.urls])

    # Per-output-dir set of already-claimed (sanitized) filenames, seeded from disk
    # once per directory then updated in-memory as entries are assigned below — so
    # two same-titled entries in one playlist never both resolve to no-suffix before
    # either file exists on disk (the race that broke concurrent downloads).
    dir_claims: dict[str, set[str]] = {}

    for url, playlist_info in zip(req.urls, playlist_results, strict=False):
        if isinstance(playlist_info, dict):
            # Reuse the same folder if this exact playlist was queued before (continuation);
            # otherwise pick a fresh, non-colliding name — sites without a real playlist
            # title all fall back to the same generic "playlist" name otherwise.
            playlist_output_dir = _queued_folder(db, playlist_info)
            if not playlist_output_dir:
                playlist_output_dir = await asyncio.to_thread(
                    unique_playlist_dir, output_dir, playlist_info["playlist_title"]
                )
            await asyncio.to_thread(os.makedirs, playlist_output_dir, exist_ok=True)

            entries = playlist_info["entries"]
            if playlist_info["is_channel"]:
                entries, dir_claims[playlist_output_dir] = await asyncio.to_thread(
                    _new_in_channel,
                    _folder_rows(db, playlist_output_dir),
                    entries,
                    playlist_output_dir,
                    req.audio_only,
                )
            elif playlist_output_dir not in dir_claims:
                dir_claims[playlist_output_dir] = await asyncio.to_thread(
                    _names_on_disk, playlist_output_dir
                )
            suffixes = await asyncio.to_thread(
                _name_suffixes, dir_claims[playlist_output_dir], [e.get("title") for e in entries]
            )

            for entry, suffix in zip(entries, suffixes, strict=True):
                entry_title = entry.get("title")
                row_options = dict(options)
                if playlist_info["own_videos"]:
                    row_options["group_by_uploader"] = False
                if suffix is not None:
                    row_options["_output_title_suffix"] = suffix
                download = Download(
                    url=entry["url"],
                    title=entry_title,
                    output_dir=playlist_output_dir,
                    status=DownloadStatus.PENDING,
                    options=json.dumps(row_options),
                    source_url=url,
                    playlist_id=playlist_info["playlist_id"],
                    playlist_title=playlist_info["playlist_title"],
                )
                db.add(download)
                db.flush()
                created_ids.append(download.id)
        else:
            row_options = dict(options)
            if playlist_info is not None:
                row_options[FOLDER_KEY] = folder_kind(url)
            download = Download(
                url=url,
                output_dir=output_dir,
                status=DownloadStatus.PENDING,
                options=json.dumps(row_options),
                source_url=url,
            )
            db.add(download)
            db.flush()
            created_ids.append(download.id)

    db.commit()

    for download_id in created_ids:
        spawn(run_download(download_id, max_concurrent))

    return {"ids": created_ids}


@router.post("/retry-failed")
async def retry_all_failed(db: Session = Depends(get_db)):
    """Re-queue every failed/cancelled download in one shot.

    Copies url/options straight from the old row (no re-probing the URL —
    it's already a resolved single video, not a playlist), then drops the
    old row so it doesn't linger alongside the retry.
    """
    max_concurrent = int(get_setting(db, "max_concurrent_downloads", "2"))
    old_rows = (
        visible_downloads(db)
        .filter(Download.status.in_([DownloadStatus.FAILED, DownloadStatus.CANCELLED]))
        .all()
    )

    created_ids: list[int] = []
    for old in old_rows:
        new = Download(
            url=old.url,
            title=old.title,
            output_dir=old.output_dir,
            status=DownloadStatus.PENDING,
            options=retry_options(old.options),
            source_url=old.source_url,
            playlist_id=old.playlist_id,
            playlist_title=old.playlist_title,
        )
        db.add(new)
        db.flush()
        created_ids.append(new.id)
        db.delete(old)

    db.commit()

    for download_id in created_ids:
        spawn(run_download(download_id, max_concurrent))

    return {"ids": created_ids}


@router.post("/{download_id}/retry")
async def retry_one(download_id: int, db: Session = Depends(get_db)):
    """Re-queue a single failed/cancelled download.

    Copies url/options straight from the old row (no re-probing — it's an
    already-resolved single video) and preserves playlist grouping fields, then
    drops the old row. Single-item mirror of /retry-failed; going through the
    plain enqueue route instead loses playlist_id (fetch_playlist_info on a lone
    entry URL returns nothing) so the retried card renders outside its folder.
    """
    old = db.get(Download, download_id)
    if old is None:
        raise HTTPException(status_code=404, detail="Download not found")

    max_concurrent = int(get_setting(db, "max_concurrent_downloads", "2"))
    new = Download(
        url=old.url,
        title=old.title,
        output_dir=old.output_dir,
        status=DownloadStatus.PENDING,
        options=retry_options(old.options),
        source_url=old.source_url,
        playlist_id=old.playlist_id,
        playlist_title=old.playlist_title,
    )
    db.add(new)
    db.flush()
    new_id = new.id
    db.delete(old)
    db.commit()

    spawn(run_download(new_id, max_concurrent))
    return {"id": new_id}


class ClearDownloadsRequest(BaseModel):
    statuses: list[str]


@router.post("/clear")
def clear_downloads(req: ClearDownloadsRequest, db: Session = Depends(get_db)):
    """Delete every download row in the given statuses, cleaning up any leftover
    partial files on disk. Restricted to terminal statuses — active downloads
    must go through /stop-all so they're cancelled, not just dropped."""
    allowed = {DownloadStatus.COMPLETED, DownloadStatus.FAILED, DownloadStatus.CANCELLED}
    statuses = [s for s in req.statuses if s in allowed]

    rows = visible_downloads(db).filter(Download.status.in_(statuses)).all()
    for d in rows:
        _cleanup_part_files(d.output_dir, output_stem(d))
        db.delete(d)

    db.commit()
    return {"cleared": len(rows)}


@router.post("/stop-all")
def stop_all_downloads(db: Session = Depends(get_db)):
    """Cancel all pending/running downloads and drop records (not resumable)."""
    active = (
        visible_downloads(db)
        .filter(Download.status.in_([DownloadStatus.PENDING, DownloadStatus.RUNNING]))
        .all()
    )

    for d in active:
        cancel_download(d.id)
        _cleanup_part_files(d.output_dir, output_stem(d))
        db.delete(d)

    db.commit()
    return {"stopped": len(active)}


@router.get("/stream")
async def stream_downloads():
    """SSE stream pushing all download states every 500ms while any are active."""

    async def generate():
        last_payload = None
        idle_ticks = 0
        while True:
            # Open/close per tick rather than holding one connection for the
            # whole (potentially indefinite) SSE lifetime — a handful of open
            # tabs/reconnects would otherwise exhaust the pool.
            db = SessionLocal()
            try:
                downloads = (
                    visible_downloads(db).order_by(Download.created_at.desc()).limit(200).all()
                )
                active_statuses = {DownloadStatus.PENDING, DownloadStatus.RUNNING}
                any_active = any(d.status in active_statuses for d in downloads)
                payload = json.dumps([_serialize(d) for d in downloads])
            finally:
                db.close()

            if payload != last_payload:
                yield f"data: {payload}\n\n"
                last_payload = payload
                idle_ticks = 0
            else:
                idle_ticks += 1

            delay = 0.5 if any_active else min(2.0 + idle_ticks * 0.5, 5.0)
            await asyncio.sleep(delay)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/ytdlp/info")
def ytdlp_info():
    return get_ytdlp_info()


@router.get("/ytdlp/impersonate-targets")
async def ytdlp_impersonate_targets():
    targets = await asyncio.to_thread(list_impersonate_targets)
    return {"targets": targets}


@router.post("/ytdlp/update")
async def ytdlp_update():
    try:
        changed = await asyncio.to_thread(tool_updates.update_each, "ytdlp", "node")
    except tool_updates.ERRORS as e:
        raise HTTPException(status_code=502, detail=f"yt-dlp update failed: {e}") from e
    return {"message": "yt-dlp updated" if changed else "Already up to date"}


@router.get("/{download_id}/thumbnail")
async def thumbnail(download_id: int):
    # Deliberately not Depends(get_db): that would hold a pooled connection
    # checked out for the whole request, including the blocking CDN fetch
    # below. A page with many rows fires one thumbnail request per row,
    # and enough of them in flight exhausts the pool for every other route.
    db = SessionLocal()
    try:
        download = db.get(Download, download_id)
        thumbnail_url = download.thumbnail_url if download else None
    finally:
        db.close()
    # The URL comes from the downloaded page's metadata, so it is the site's to choose: only fetch
    # web addresses, never a `file:` path on this machine.
    if not thumbnail_url or urllib.parse.urlparse(thumbnail_url).scheme not in ("http", "https"):
        raise HTTPException(404, "No thumbnail")

    def _fetch():
        req = urllib.request.Request(  # noqa: S310 - scheme checked above
            thumbnail_url, headers={"User-Agent": "Mozilla/5.0"}
        )
        with urllib.request.urlopen(req, timeout=10) as resp:  # noqa: S310 - scheme checked above
            return resp.read(), resp.headers.get("Content-Type", "image/jpeg")

    try:
        data, content_type = await asyncio.to_thread(_fetch)
    except Exception as exc:
        raise HTTPException(502, "Could not fetch thumbnail") from exc
    return Response(content=data, media_type=content_type, headers={"Cache-Control": "no-store"})


@router.get("/{download_id}/stream")
def stream_file(download_id: int, db: Session = Depends(get_db)):
    """A downloaded file for the player, with Range support. Ogg Opus, and an MP3 or raw AAC
    file that states no length, are sent as a copy of the same audio, not re-encoded, so that
    the length is right and seeking works."""
    download = db.get(Download, download_id)
    if not download:
        raise HTTPException(404, "Download not found")
    path = download.output_path
    db.close()  # making a copy takes a moment: hold no session over it
    if not path or not os.path.isfile(path):
        raise HTTPException(404, "File not found on disk")
    return player_file_response(path, {})


@router.delete("/{download_id}", status_code=204)
def cancel_download_route(
    download_id: int,
    delete_file: bool = False,
    db: Session = Depends(get_db),
):
    download = db.get(Download, download_id)
    if not download:
        raise HTTPException(404, "Download not found")

    # Cancel if active — do this before deleting the record because
    # _run_download_sync will see None from db.get() and return early
    if download.status in (DownloadStatus.PENDING, DownloadStatus.RUNNING):
        cancel_download(download_id)

    # Always sweep .part/.ytdl leftovers, not just for active downloads — a
    # failed download can leave partial files behind with nothing else to
    # clean them up, so "remove from list" should mean no trace on disk.
    _cleanup_part_files(download.output_dir, output_stem(download))

    if delete_file and download.output_path and os.path.isfile(download.output_path):
        try:
            with letting_go(download.output_path):
                os.remove(download.output_path)
        except OSError:
            pass

    db.delete(download)
    db.commit()
