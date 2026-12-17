import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text as sa_text
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.settings import get_setting, set_setting
from app.queue import update_max_concurrent
from app.services import fs_watcher, gpu_accel, playback_copy, show_pool, thumbs, translate_packs
from app.services.downloader import set_max_concurrent as set_max_concurrent_downloads
from app.services.gpu_pool import detect_gpus
from app.services.image_analyzer import release_sessions
from app.services.model_manager import (
    NUDENET_MODELS,
    is_nudenet_downloaded,
)

router = APIRouter(prefix="/settings", tags=["settings"])

_CONCURRENT_KEY = "max_concurrent_transcodes"
_CONCURRENT_DEFAULT = "1"
_JOBS_KEY = "max_concurrent_jobs"
_JOBS_DEFAULT = "1"
_AUDIO_CONCURRENT_KEY = "max_concurrent_audio_transcodes"
_AUDIO_CONCURRENT_DEFAULT = "1"
_IMAGE_CONCURRENT_KEY = "max_concurrent_image_compress"
_IMAGE_CONCURRENT_DEFAULT = "1"
_TMDB_KEY = "tmdb_api_key"
_NUDENET_MODEL_KEY = "nudenet_model"
_NUDENET_MODEL_DEFAULT = "320n"
_BATCH_SIZE_KEY = "scan_batch_size"
_BATCH_SIZE_DEFAULT = "4"
_PREFETCH_KEY = "scan_prefetch"
_PREFETCH_DEFAULT = "4"
_SUBTITLE_LANGUAGES_KEY = "subtitle_languages"
_SUBTITLE_LANGUAGES_DEFAULT = "en"
_SUBTITLE_SYNC_ENGINE_KEY = "subtitle_sync_engine"
_SUBTITLE_SYNC_ENGINE_DEFAULT = "alass"
_SUBTITLE_TRANSLATE_DROP_HI_KEY = "subtitle_translate_drop_hi"
_SUBTITLE_TRANSLATE_DROP_HI_DEFAULT = "false"
_DOWNLOAD_DIR_KEY = "download_dir"
_DOWNLOAD_DIR_DEFAULT = "/media/downloads"
_MAX_DOWNLOADS_KEY = "max_concurrent_downloads"
_MAX_DOWNLOADS_DEFAULT = "2"
_YTDLP_CHANNEL_KEY = "ytdlp_channel"
_YTDLP_CHANNEL_DEFAULT = "stable"
_THEME_KEY = "theme"
_THEME_DEFAULT = "parallax"
# Themes live in the frontend (src/themes registry); the backend only checks the id is a safe
# slug, because it is stamped into index.html's `data-theme` attribute. The frontend falls back
# to its default for an id it has no theme for.
THEME_ID_PATTERN = r"^[a-z0-9-]{1,32}$"
THEME_DEFAULT = _THEME_DEFAULT
_THEME_ID_RE = re.compile(r"[a-z0-9-]{1,32}")


def safe_theme_id(value: object) -> str:
    if isinstance(value, str) and _THEME_ID_RE.fullmatch(value):
        return value
    return _THEME_DEFAULT


def get_theme(db: Session) -> str:
    """The saved theme id; anything malformed (hand-edited row) falls back to the default."""
    return safe_theme_id(get_setting(db, _THEME_KEY, _THEME_DEFAULT))


class GPUInfo(BaseModel):
    vendor: str
    label: str


class SettingsRead(BaseModel):
    max_concurrent_transcodes: int
    max_concurrent_jobs: int
    max_concurrent_audio_transcodes: int
    max_concurrent_image_compress: int
    tmdb_api_key: str
    nudenet_model: str
    speech_model: str
    scan_batch_size: int
    scan_prefetch: int
    library_check_minutes: int
    subtitle_languages: str
    subtitle_sync_engine: str
    subtitle_translate_drop_hi: bool
    gpu_accel_enabled: bool
    gpu_accel_count: int
    download_dir: str
    max_concurrent_downloads: int
    shows_concurrent_downloads: int
    shows_delay_seconds: int
    shows_delay_jitter_seconds: int
    ytdlp_channel: str
    theme: str
    encoder_family: str
    concurrent_limit_hint: int | None
    detected_gpus: list[GPUInfo]


class SettingsUpdate(BaseModel):
    max_concurrent_transcodes: int | None = Field(default=None, ge=1, le=32)
    max_concurrent_jobs: int | None = Field(default=None, ge=1, le=32)
    max_concurrent_audio_transcodes: int | None = Field(default=None, ge=1, le=32)
    max_concurrent_image_compress: int | None = Field(default=None, ge=1, le=32)
    tmdb_api_key: str | None = Field(default=None, max_length=128)
    nudenet_model: str | None = None
    speech_model: str | None = Field(
        default=None, description="Speech-to-text model Generate uses, e.g. whisper-small"
    )
    scan_batch_size: int | None = Field(default=None, ge=1, le=32)
    scan_prefetch: int | None = Field(default=None, ge=1, le=20)
    library_check_minutes: int | None = Field(
        default=None,
        ge=1,
        le=10080,
        description="How often every library is checked against its folder, in minutes",
    )
    subtitle_languages: str | None = Field(default=None, max_length=64)
    subtitle_sync_engine: str | None = Field(default=None, pattern="^(alass|ffsubsync)$")
    subtitle_translate_drop_hi: bool | None = None
    gpu_accel_enabled: bool | None = None
    gpu_accel_count: int | None = Field(default=None, ge=0, le=64)
    download_dir: str | None = Field(default=None, max_length=512)
    max_concurrent_downloads: int | None = Field(default=None, ge=1, le=5)
    shows_concurrent_downloads: int | None = Field(
        default=None,
        ge=0,
        le=5,
        description="Videos all shows download at once; 0 follows the Downloads limit",
    )
    shows_delay_seconds: int | None = Field(
        default=None, ge=0, le=3600, description="Seconds to wait between show videos"
    )
    shows_delay_jitter_seconds: int | None = Field(
        default=None, ge=0, le=3600, description="Up to this many extra random seconds to wait"
    )
    ytdlp_channel: str | None = Field(default=None, pattern="^(stable|nightly)$")
    theme: str | None = Field(default=None, pattern=THEME_ID_PATTERN)


def _read_settings(db: Session) -> SettingsRead:
    from app.services.encoder import get_concurrent_limit_hint, get_encoder_family

    return SettingsRead(
        max_concurrent_transcodes=int(get_setting(db, _CONCURRENT_KEY, _CONCURRENT_DEFAULT)),
        max_concurrent_jobs=int(get_setting(db, _JOBS_KEY, _JOBS_DEFAULT)),
        max_concurrent_audio_transcodes=int(
            get_setting(db, _AUDIO_CONCURRENT_KEY, _AUDIO_CONCURRENT_DEFAULT)
        ),
        max_concurrent_image_compress=int(
            get_setting(db, _IMAGE_CONCURRENT_KEY, _IMAGE_CONCURRENT_DEFAULT)
        ),
        tmdb_api_key=get_setting(db, _TMDB_KEY, ""),
        nudenet_model=get_setting(db, _NUDENET_MODEL_KEY, _NUDENET_MODEL_DEFAULT),
        speech_model=get_setting(
            db, translate_packs.SPEECH_MODEL_KEY, translate_packs.DEFAULT_SPEECH_MODEL
        ),
        scan_batch_size=int(get_setting(db, _BATCH_SIZE_KEY, _BATCH_SIZE_DEFAULT)),
        scan_prefetch=int(get_setting(db, _PREFETCH_KEY, _PREFETCH_DEFAULT)),
        library_check_minutes=fs_watcher.library_check_minutes(db),
        subtitle_languages=get_setting(db, _SUBTITLE_LANGUAGES_KEY, _SUBTITLE_LANGUAGES_DEFAULT),
        subtitle_sync_engine=get_setting(
            db, _SUBTITLE_SYNC_ENGINE_KEY, _SUBTITLE_SYNC_ENGINE_DEFAULT
        ),
        subtitle_translate_drop_hi=get_setting(
            db, _SUBTITLE_TRANSLATE_DROP_HI_KEY, _SUBTITLE_TRANSLATE_DROP_HI_DEFAULT
        )
        == "true",
        gpu_accel_enabled=gpu_accel.read_settings(db)[0],
        gpu_accel_count=gpu_accel.read_settings(db)[1],
        download_dir=get_setting(db, _DOWNLOAD_DIR_KEY, _DOWNLOAD_DIR_DEFAULT),
        max_concurrent_downloads=int(get_setting(db, _MAX_DOWNLOADS_KEY, _MAX_DOWNLOADS_DEFAULT)),
        shows_concurrent_downloads=int(get_setting(db, show_pool.CONCURRENT_KEY, "0")),
        shows_delay_seconds=int(get_setting(db, show_pool.DELAY_KEY, "0")),
        shows_delay_jitter_seconds=int(get_setting(db, show_pool.JITTER_KEY, "0")),
        ytdlp_channel=get_setting(db, _YTDLP_CHANNEL_KEY, _YTDLP_CHANNEL_DEFAULT),
        theme=get_theme(db),
        encoder_family=get_encoder_family(),
        concurrent_limit_hint=get_concurrent_limit_hint(),
        detected_gpus=[GPUInfo(vendor=d.vendor, label=d.label) for d in detect_gpus()],
    )


@router.get("", response_model=SettingsRead)
def get_settings(db: Session = Depends(get_db)):
    return _read_settings(db)


@router.patch("", response_model=SettingsRead)
def update_settings(body: SettingsUpdate, db: Session = Depends(get_db)):
    model_changed = False

    if body.nudenet_model is not None:
        if body.nudenet_model not in NUDENET_MODELS:
            raise HTTPException(400, f"Unknown NudeNet model: {body.nudenet_model}")
        if not is_nudenet_downloaded(body.nudenet_model):
            raise HTTPException(422, f"NudeNet model '{body.nudenet_model}' is not downloaded yet")
        set_setting(db, _NUDENET_MODEL_KEY, body.nudenet_model)
        model_changed = True

    if body.speech_model is not None:
        pack = translate_packs.get_pack(body.speech_model)
        if pack is None or pack.get("kind") != "speech":
            raise HTTPException(400, f"Unknown speech model: {body.speech_model}")
        if not translate_packs.is_installed(pack):
            raise HTTPException(422, f"{pack['name']} is not installed yet")
        set_setting(db, translate_packs.SPEECH_MODEL_KEY, body.speech_model)

    if body.max_concurrent_transcodes is not None:
        set_setting(db, _CONCURRENT_KEY, str(body.max_concurrent_transcodes))

    if body.max_concurrent_jobs is not None:
        set_setting(db, _JOBS_KEY, str(body.max_concurrent_jobs))
        try:
            update_max_concurrent(body.max_concurrent_jobs)
        except Exception:
            pass

    if body.max_concurrent_audio_transcodes is not None:
        set_setting(db, _AUDIO_CONCURRENT_KEY, str(body.max_concurrent_audio_transcodes))

    if body.max_concurrent_image_compress is not None:
        set_setting(db, _IMAGE_CONCURRENT_KEY, str(body.max_concurrent_image_compress))

    if body.tmdb_api_key is not None:
        set_setting(db, _TMDB_KEY, body.tmdb_api_key)

    if body.scan_batch_size is not None:
        set_setting(db, _BATCH_SIZE_KEY, str(body.scan_batch_size))

    if body.scan_prefetch is not None:
        set_setting(db, _PREFETCH_KEY, str(body.scan_prefetch))

    if body.library_check_minutes is not None:
        set_setting(db, fs_watcher.LIBRARY_CHECK_KEY, str(body.library_check_minutes))
        fs_watcher.check_interval_changed()

    if body.subtitle_languages is not None:
        set_setting(db, _SUBTITLE_LANGUAGES_KEY, body.subtitle_languages)

    if body.subtitle_sync_engine is not None:
        set_setting(db, _SUBTITLE_SYNC_ENGINE_KEY, body.subtitle_sync_engine)

    if body.subtitle_translate_drop_hi is not None:
        set_setting(
            db,
            _SUBTITLE_TRANSLATE_DROP_HI_KEY,
            "true" if body.subtitle_translate_drop_hi else "false",
        )

    if body.gpu_accel_enabled is not None:
        set_setting(db, gpu_accel.SETTING_ENABLED, "true" if body.gpu_accel_enabled else "false")
    if body.gpu_accel_count is not None:
        set_setting(db, gpu_accel.SETTING_COUNT, str(body.gpu_accel_count))

    if body.download_dir is not None:
        set_setting(db, _DOWNLOAD_DIR_KEY, body.download_dir)

    if body.max_concurrent_downloads is not None:
        set_setting(db, _MAX_DOWNLOADS_KEY, str(body.max_concurrent_downloads))
        set_max_concurrent_downloads(body.max_concurrent_downloads)
    for key, value in (
        (show_pool.CONCURRENT_KEY, body.shows_concurrent_downloads),
        (show_pool.DELAY_KEY, body.shows_delay_seconds),
        (show_pool.JITTER_KEY, body.shows_delay_jitter_seconds),
    ):
        if value is not None:
            set_setting(db, key, str(value))
    if body.ytdlp_channel is not None:
        set_setting(db, _YTDLP_CHANNEL_KEY, body.ytdlp_channel)

    if body.theme is not None:
        set_setting(db, _THEME_KEY, body.theme)

    if model_changed:
        release_sessions()

    return _read_settings(db)


@router.post("/purge-library-data", status_code=204)
def purge_library_data(db: Session = Depends(get_db)):
    """Delete all libraries, files, and derived data. Settings and AI models are preserved."""
    from app.models.audio_file import AudioFile
    from app.models.audio_library import AudioLibrary
    from app.models.file import File
    from app.models.image import ImageDetection, ImageFile
    from app.models.image_library import ImageLibrary
    from app.models.library import Library
    from app.models.schedule import Schedule
    from app.services import fs_watcher

    # Stop all watchers first
    fs_watcher.shutdown()
    fs_watcher.init()

    db.query(File).delete(synchronize_session=False)
    db.query(Schedule).delete(synchronize_session=False)

    all_images = db.query(ImageFile).all()
    image_ids = [img.id for img in all_images]
    if image_ids:
        db.query(ImageDetection).filter(ImageDetection.image_id.in_(image_ids)).delete(
            synchronize_session=False
        )
    db.query(ImageFile).delete(synchronize_session=False)
    db.query(ImageLibrary).delete(synchronize_session=False)

    # Audio: no detections or thumbnails — just files then libraries
    db.query(AudioFile).delete(synchronize_session=False)
    db.query(AudioLibrary).delete(synchronize_session=False)

    from app.models.download import Download

    db.query(Download).delete()

    # Null out library_id on job records before deleting libraries (FK)
    db.execute(sa_text("UPDATE jobs SET library_id = NULL WHERE library_id IS NOT NULL"))
    db.query(Library).delete(synchronize_session=False)

    db.commit()
    thumbs.clear_all()
    playback_copy.clear()
