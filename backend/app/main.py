import logging
import mimetypes
import os
import threading
from contextlib import asynccontextmanager
from datetime import UTC

from fastapi import FastAPI
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from app.api.audio_compress import router as audio_compress_router
from app.api.audio_controls import router as audio_controls_router
from app.api.audio_files import router as audio_files_router
from app.api.audio_libraries import router as audio_libraries_router
from app.api.audio_toolbox import router as audio_toolbox_router
from app.api.auth import auth_error_handler
from app.api.auth import router as auth_router
from app.api.catalogue import router as catalogue_router
from app.api.compress import router as compress_router
from app.api.credits import router as credits_router
from app.api.downloads import router as downloads_router
from app.api.errors import overflow_error_handler
from app.api.file_details import router as file_details_router
from app.api.files import router as files_router
from app.api.folder_ops import folder_op_error_handler
from app.api.folder_ops import router as folder_ops_router
from app.api.galleries import router as galleries_router
from app.api.hardware import router as hardware_router
from app.api.health import router as health_router
from app.api.identify import name_clash_handler, protected_folder_error_handler
from app.api.identify import router as identify_router
from app.api.image_compress import router as image_compress_router
from app.api.image_libraries import router as image_libraries_router
from app.api.image_upscale import router as image_upscale_router
from app.api.images import router as images_router
from app.api.jobs import files_busy_handler
from app.api.jobs import router as jobs_router
from app.api.libraries import router as libraries_router
from app.api.library_folders import router as library_folders_router
from app.api.maintenance import router as maintenance_router
from app.api.models import router as models_router
from app.api.observatory import OBSERVATORY_ERRORS, observatory_error_handler
from app.api.observatory import router as observatory_router
from app.api.organize import router as organize_router
from app.api.organize import sandbox_error_handler
from app.api.originals import router as originals_router
from app.api.settings import get_theme, safe_theme_id
from app.api.settings import router as settings_router
from app.api.show_folder import router as show_folder_router
from app.api.show_previews import router as show_previews_router
from app.api.shows import router as shows_router
from app.api.splice import router as splice_router
from app.api.stats import router as stats_router
from app.api.stream import router as stream_router
from app.api.subtitle_files import router as subtitle_files_router
from app.api.subtitle_files import subtitle_file_error_handler
from app.api.subtitle_packs import language_router as language_model_router
from app.api.subtitle_packs import router as subtitle_packs_router
from app.api.subtitle_packs import speech_router as speech_models_router
from app.api.subtitle_run import router as subtitle_run_router
from app.api.subtitles import router as subtitles_router
from app.api.tool_updates import router as tool_updates_router
from app.api.toolbox import router as toolbox_router
from app.auth import AuthMiddleware, auth_enabled, install_openapi_security
from app.config import GALLERY_DL_DIR
from app.database import SessionLocal, init_db
from app.observatory_db import init_observatory_db
from app.queue import start_worker
from app.services import gpu_accel, originals
from app.services.auth import AuthError
from app.services.common import spawn
from app.services.encoder import detect_encoder
from app.services.folder_ops import FolderOpError
from app.services.folder_ops import recover as recover_folder_change
from app.services.job_files import FilesBusy
from app.services.protected_folders import ProtectedFolder
from app.services.renamer import NameClash
from app.services.sandbox_common import SandboxError
from app.services.subtitle_files import SubtitleFileError

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

STATIC_DIR = os.path.join(os.path.dirname(__file__), "../static")


def stamp_theme(html: str, theme: str) -> str:
    """Stamp `data-theme` on index.html's <html> tag. The id is re-validated here (not only on
    the settings write), so a bad value can never inject markup into the page."""
    return html.replace("<html ", f'<html data-theme="{safe_theme_id(theme)}" ', 1)


def _cleanup_legacy_dirs():
    """Remove directories that are no longer used after the seek-based keyframe refactor."""
    import shutil

    from app.config import DATA_DIR

    keyframes_dir = os.path.join(DATA_DIR, "video-keyframes")
    if os.path.isdir(keyframes_dir):
        shutil.rmtree(keyframes_dir, ignore_errors=True)


def _sweep_orphaned_thumbnails():
    """Delete thumbnails whose file no longer has a row, and temp files a stop left behind.

    Row ids get reused (SQLite rowid reuse after a delete), so a thumbnail that outlived its file
    would be served under a later, unrelated one. Every place that forgets a row drops its
    thumbnail; this runs every start (a directory listing and a set difference) as defence in
    depth.
    """
    from app.database import SessionLocal
    from app.models.file import File
    from app.models.image import ImageFile
    from app.services import thumbs

    db = SessionLocal()
    try:
        live = {
            "video": {fid for (fid,) in db.query(File.id)},
            "image": {iid for (iid,) in db.query(ImageFile.id)},
        }
    finally:
        db.close()
    removed = thumbs.sweep_orphans("video", live["video"]) + thumbs.sweep_orphans(
        "image", live["image"]
    )
    if removed:
        print(f"[startup] Removed {removed} orphaned thumbnail file(s)", flush=True)


def _reap_orphaned_downloads():
    """Mark any downloads still running/pending at startup as failed — killed mid-run."""
    from datetime import datetime

    from app.database import SessionLocal
    from app.models.download import Download, DownloadStatus

    db = SessionLocal()
    try:
        orphans = (
            db.query(Download)
            .filter(Download.status.in_([DownloadStatus.RUNNING, DownloadStatus.PENDING]))
            .all()
        )
        for d in orphans:
            d.status = DownloadStatus.FAILED
            d.error = "Interrupted by container restart"
            d.finished_at = datetime.now(UTC).replace(tzinfo=None)
        if orphans:
            db.commit()
    finally:
        db.close()


def _reap_orphaned_galleries():
    """Mark gallery downloads still running/pending at startup as failed — killed mid-run."""
    from datetime import datetime

    from app.database import SessionLocal
    from app.models.gallery_download import GalleryDownload, GalleryDownloadStatus

    db = SessionLocal()
    try:
        orphans = (
            db.query(GalleryDownload)
            .filter(
                GalleryDownload.status.in_(
                    [GalleryDownloadStatus.RUNNING, GalleryDownloadStatus.PENDING]
                )
            )
            .all()
        )
        for g in orphans:
            g.status = GalleryDownloadStatus.FAILED
            g.error = "Interrupted by container restart"
            g.finished_at = datetime.now(UTC).replace(tzinfo=None)
        if orphans:
            db.commit()
    finally:
        db.close()


def _reap_orphaned_jobs():
    """Mark orphaned jobs at startup as cancelled (killed mid-run)."""
    from datetime import datetime

    from app.database import SessionLocal
    from app.models.job import Job, JobStatus

    db = SessionLocal()
    try:
        orphans = db.query(Job).filter(Job.status.in_([JobStatus.RUNNING, JobStatus.PENDING])).all()
        reaped = [(j.id, j.type, j.status) for j in orphans]
        for job in orphans:
            job.status = JobStatus.CANCELLED
            job.error = "Interrupted by container restart"
            job.finished_at = datetime.now(UTC).replace(tzinfo=None)
        if orphans:
            db.commit()
            summary = ", ".join(f"#{jid} {jtype} ({jstatus})" for jid, jtype, jstatus in reaped)
            print(f"[startup] Reaped {len(orphans)} orphaned job(s): {summary}", flush=True)
    finally:
        db.close()


def _sweep_observatory_cache():
    """In the background: delete Observatory cache files that belong to no live library (the old
    flat layout, a removed library's leftovers). Skipped when the library list cannot be read,
    so a failure never wipes a live library's cache."""

    def run():
        from app.models.library_folder import LibraryFolder
        from app.services import observatory_cache

        try:
            with SessionLocal() as db:
                active = {
                    i
                    for (i,) in db.query(LibraryFolder.id).filter(
                        LibraryFolder.removed_at.is_(None)
                    )
                }
            observatory_cache.sweep_strays(active)
        except Exception:
            logging.getLogger(__name__).exception("Observatory cache sweep skipped")

    threading.Thread(target=run, daemon=True, name="observatory-cache-sweep").start()


_DEAD_COLUMNS = [
    ("files", "clip_embedding"),
    ("images", "clip_embedding"),
    ("images", "siglip_embedding"),
    ("libraries", "scan_automatically"),
    ("libraries", "auto_transcode_corrupt"),
    ("audio_libraries", "scan_automatically"),
]


def _drop_dead_columns():
    """One-time: columns nothing reads or writes any more (SQLite 3.35+ can drop them)."""
    import sqlalchemy as sa

    from app.database import engine

    with engine.connect() as conn:
        for table, column in _DEAD_COLUMNS:
            cols = [row[1] for row in conn.execute(sa.text(f"PRAGMA table_info({table})"))]
            if column in cols:
                conn.execute(sa.text(f"ALTER TABLE {table} DROP COLUMN {column}"))
        conn.commit()


def _seed_max_concurrent_jobs():
    """One-time: `max_concurrent_jobs` (app-wide job dispatcher concurrency)
    used to be the same setting as `max_concurrent_transcodes`, which is now
    redefined as per-GPU capacity for Compress/Toolbox file scheduling and no
    longer drives the job queue. Seed the new key from the old stored value
    so upgrading doesn't silently serialize the job queue down to the
    default of 1. No-op once `max_concurrent_jobs` has its own stored value."""
    from app.database import SessionLocal
    from app.models.settings import Setting, get_setting, set_setting

    db = SessionLocal()
    try:
        if db.get(Setting, "max_concurrent_jobs") is not None:
            return
        old = get_setting(db, "max_concurrent_transcodes", "1")
        set_setting(db, "max_concurrent_jobs", old)
    finally:
        db.close()


def _boot_auth():
    """Sign everyone out (every start is a fresh login), and say so loudly when auth is off."""
    from app.services import auth as auth_service

    if not auth_enabled():
        logging.getLogger("parallax.auth").warning(
            "PARALLAX_AUTH=off: authentication is DISABLED. Anyone who can reach this server "
            "can use and delete everything in it."
        )
    db = SessionLocal()
    try:
        auth_service.delete_all_sessions(db)
    finally:
        db.close()


def safe_static_file(static_dir: str, full_path: str) -> str | None:
    """The file under `static_dir` that `full_path` names, or None. Never leaves `static_dir`
    (a `..` path used to read arbitrary files, and this route is public by design)."""
    if not full_path:
        return None
    root = os.path.realpath(static_dir)
    candidate = os.path.realpath(os.path.join(root, full_path))
    if os.path.commonpath([root, candidate]) != root or not os.path.isfile(candidate):
        return None
    return candidate


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    if init_observatory_db():
        _sweep_observatory_cache()
    from app import compat

    compat.at_start()  # what an older version left behind (`compat.py`)
    _boot_auth()
    gpu_accel.apply_env()  # before any worker is spawned
    os.makedirs(GALLERY_DL_DIR, exist_ok=True)
    _cleanup_legacy_dirs()
    _drop_dead_columns()
    _seed_max_concurrent_jobs()
    _sweep_orphaned_thumbnails()
    _reap_orphaned_jobs()
    from app.services import show_relocate

    with SessionLocal() as db:
        recover_folder_change(db)  # before anything reads the paths it rewrites
        show_relocate.recover()
        originals.recover(db)  # back-ups a stop interrupted
    _reap_orphaned_downloads()
    _reap_orphaned_galleries()
    from app.services import show_sync

    show_sync.reap_orphans()
    from app.services.subtitle_preview import sweep_previews

    sweep_previews()  # temporary candidate previews never outlive an hour
    from app.services.shared_audio import prune_cache_from_db

    prune_cache_from_db()  # fingerprints of deleted or changed files
    from app.services.subtitle_downloads import sweep as sweep_downloads

    sweep_downloads()
    from app.services import playback_copy

    playback_copy.clear()
    detect_encoder()
    from app.models.settings import get_setting
    from app.queue import init_queue

    _db = SessionLocal()
    try:
        n = int(get_setting(_db, "max_concurrent_jobs", "1"))
    finally:
        _db.close()
    init_queue(n)
    await start_worker()
    from app.services import fs_watcher

    fs_watcher.init()
    fs_watcher.watch_all_libraries()

    # Clear a leftover stream remux on boot and idle-sweep it on a timer —
    # otherwise a multi-GB `current.mp4` lingers until the next AC3/DTS playback.
    from app.services import stream_cache

    stream_cache.start_sweeper()

    # Audio lengths stored before they were checked are put right once, in the background.
    from app.services import length_backfill

    length_backfill.start()

    # Favorites starred before they carried a fingerprint get one, in the background.
    from app.services import observatory_data

    observatory_data.start_fingerprinting()

    # Organize's thumbnail cache is per-session: wipe it on boot (background thread). While
    # the app runs it is still trimmed by age + size, lazily, from thumbnail requests.
    from app.services import organize_files

    threading.Thread(target=organize_files.clear_thumbnail_cache, daemon=True).start()

    # The downloaded tools update in the background, so no network ever delays boot.
    from app.services import tool_updates

    updates = spawn(tool_updates.run())

    yield
    updates.cancel()
    fs_watcher.shutdown()
    stream_cache.stop_sweeper()


_API_DESCRIPTION = (
    "The HTTP API behind the Parallax web app. Everything the app does in the browser goes "
    "through these routes, all under `/api`."
)

_OPENAPI_TAGS = [
    {"name": "health", "description": "Liveness check."},
    {
        "name": "auth",
        "description": "The one account: first-run setup, sign in and out, change credentials.",
    },
    {
        "name": "libraries",
        "description": "Video libraries: add, scan, remove, plus duplicate and cleanup helpers.",
    },
    {
        "name": "file-details",
        "description": "Everything the media tools can read from one video, image or audio file.",
    },
    {
        "name": "library-folders",
        "description": "Folders added once and shared by the video, image and audio libraries.",
    },
    {
        "name": "catalogue",
        "description": "One slim row per file, for any media type, with which measurements exist.",
    },
    {"name": "files", "description": "Browse, stream and thumbnail video files."},
    {"name": "compress", "description": "Re-encode videos to a smaller size or resolution."},
    {
        "name": "toolbox",
        "description": "Per-file video fixes: trim, audio channel, rotate, normalize, sync.",
    },
    {"name": "splice", "description": "Join several videos into one new file."},
    {
        "name": "originals",
        "description": "Backups kept in `_originals` folders: list, restore, delete.",
    },
    {
        "name": "maintenance",
        "description": "Server maintenance run on demand: leftover download files and kept "
        "backups of removed libraries. Each task lists first and deletes only what is chosen.",
    },
    {
        "name": "audio-libraries",
        "description": "Audio libraries: add, scan, remove, and find duplicates.",
    },
    {"name": "audio-files", "description": "Browse, stream and delete audio files."},
    {
        "name": "audio-compress",
        "description": "Re-encode audio to Opus, AAC or MP3 at a target bitrate.",
    },
    {
        "name": "audio-toolbox",
        "description": "Audio fixes: trim, channel fix and loudness normalization.",
    },
    {"name": "image-libraries", "description": "Image libraries: add, scan and remove."},
    {
        "name": "images",
        "description": (
            "Browse images, content detections, duplicates, "
            "and the Live Photo clips paired with photos."
        ),
    },
    {"name": "image-upscale", "description": "Make larger or sharper copies of images."},
    {"name": "image-compress", "description": "Shrink images and estimate the savings."},
    {
        "name": "jobs",
        "description": "Background jobs: list, inspect logs, cancel, and a live event stream.",
    },
    {
        "name": "identify",
        "description": "Rename videos to Plex, Jellyfin and Kodi naming, with TMDB matching.",
    },
    {
        "name": "subtitles",
        "description": "Scan for missing subtitles, download, sync, translate and delete them.",
    },
    {
        "name": "hardware",
        "description": "Detected graphics cards and the optional NVIDIA acceleration package.",
    },
    {
        "name": "subtitle-packs",
        "description": "Offline translation packs, speech models and the language detection "
        "model: list, install, remove.",
    },
    {
        "name": "organize",
        "description": "Browse any folder and move, rename or delete what is in it.",
    },
    {
        "name": "audio-controls",
        "description": "Browse a chosen folder of videos and read their audio tracks.",
    },
    {
        "name": "observatory",
        "description": "Browse a chosen folder as a library: folders, favorites, names and covers.",
    },
    {"name": "downloads", "description": "Save videos and audio from links."},
    {"name": "galleries", "description": "Fetch galleries and albums of images and clips."},
    {"name": "shows", "description": "Custom shows built from channels and playlists."},
    {"name": "models", "description": "Content detection models: list, download, remove."},
    {
        "name": "stream",
        "description": "Prepare and serve playback for videos with sound browsers cannot play.",
    },
    {"name": "stats", "description": "Lifetime usage statistics shown on the Home page."},
    {"name": "credits", "description": "Credits and licences for everything Parallax uses."},
    {"name": "settings", "description": "App settings, and the purge of all library data."},
]

app = FastAPI(
    title="Parallax API",
    description=_API_DESCRIPTION,
    openapi_tags=_OPENAPI_TAGS,
    lifespan=lifespan,
)

# No CORS middleware on purpose: the SPA is same-origin (Vite dev uses its /api proxy), and a
# wildcard policy let any web page open in the owner's browser call a reachable instance.
# Everything under /api (and the docs pages) sits behind this default-deny middleware; the
# only exceptions are the allowlist in app/auth.py.
app.add_middleware(AuthMiddleware)
install_openapi_security(app)

# Typed service errors mapped to status + {"detail": ...} once (CODE_CONVENTIONS B3).
app.add_exception_handler(SandboxError, sandbox_error_handler)
for _observatory_error in OBSERVATORY_ERRORS:
    app.add_exception_handler(_observatory_error, observatory_error_handler)
app.exception_handler(FilesBusy)(files_busy_handler)
app.add_exception_handler(AuthError, auth_error_handler)
app.add_exception_handler(SubtitleFileError, subtitle_file_error_handler)
app.exception_handler(FolderOpError)(folder_op_error_handler)
app.exception_handler(ProtectedFolder)(protected_folder_error_handler)
app.exception_handler(NameClash)(name_clash_handler)
app.add_exception_handler(OverflowError, overflow_error_handler)

app.include_router(health_router, prefix="/api")
app.include_router(auth_router, prefix="/api")
app.include_router(libraries_router, prefix="/api")
app.include_router(library_folders_router, prefix="/api")
app.include_router(folder_ops_router, prefix="/api")
app.include_router(catalogue_router, prefix="/api")
app.include_router(audio_libraries_router, prefix="/api")
app.include_router(files_router, prefix="/api")
app.include_router(audio_files_router, prefix="/api")
app.include_router(jobs_router, prefix="/api")
app.include_router(file_details_router, prefix="/api")
app.include_router(settings_router, prefix="/api")
app.include_router(maintenance_router, prefix="/api")
app.include_router(originals_router, prefix="/api")
app.include_router(organize_router, prefix="/api")
app.include_router(audio_controls_router, prefix="/api")
app.include_router(observatory_router, prefix="/api")
app.include_router(identify_router, prefix="/api")
app.include_router(image_libraries_router, prefix="/api")
app.include_router(images_router, prefix="/api")
app.include_router(models_router, prefix="/api")
app.include_router(subtitles_router, prefix="/api")
app.include_router(subtitle_files_router, prefix="/api")
app.include_router(subtitle_run_router, prefix="/api")
app.include_router(subtitle_packs_router, prefix="/api")
app.include_router(speech_models_router, prefix="/api")
app.include_router(language_model_router, prefix="/api")
app.include_router(hardware_router, prefix="/api")
app.include_router(compress_router, prefix="/api", tags=["compress"])
app.include_router(audio_compress_router, prefix="/api", tags=["audio-compress"])
app.include_router(image_upscale_router, prefix="/api")
app.include_router(image_compress_router, prefix="/api")
app.include_router(audio_toolbox_router, prefix="/api")
app.include_router(downloads_router, prefix="/api")
app.include_router(tool_updates_router, prefix="/api")
app.include_router(stats_router, prefix="/api")
app.include_router(credits_router, prefix="/api")
app.include_router(galleries_router, prefix="/api")
app.include_router(show_folder_router, prefix="/api")  # before the routes with a show's id
app.include_router(shows_router, prefix="/api")
app.include_router(show_previews_router, prefix="/api")
app.include_router(splice_router, prefix="/api", tags=["splice"])
app.include_router(toolbox_router, prefix="/api", tags=["toolbox"])
app.include_router(stream_router, prefix="/api")

# The image's Python does not know the bundled fonts' type, and would send them as text.
mimetypes.add_type("font/woff2", ".woff2")

# Serve the built React frontend — must come after all API routes
if os.path.isdir(STATIC_DIR):
    app.mount("/assets", StaticFiles(directory=os.path.join(STATIC_DIR, "assets")), name="assets")

    def _index_html() -> HTMLResponse:
        """index.html with the saved theme stamped on <html>, so the first paint is already
        themed (no flash of the default theme, even in a fresh browser or incognito)."""
        with open(os.path.join(STATIC_DIR, "index.html"), encoding="utf-8") as fh:
            html = fh.read()
        db = SessionLocal()
        try:
            theme = get_theme(db)
        finally:
            db.close()
        return HTMLResponse(stamp_theme(html, theme), headers={"Cache-Control": "no-cache"})

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        candidate = safe_static_file(STATIC_DIR, full_path)
        if candidate:
            return FileResponse(candidate)
        return await run_in_threadpool(_index_html)
else:

    @app.get("/{full_path:path}")
    async def frontend_not_built(full_path: str):
        return JSONResponse(
            {"message": "Frontend not built. Run: cd frontend && npm run build"},
            status_code=200,
        )
