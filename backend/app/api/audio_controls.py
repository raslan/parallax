"""The Audio Controls page's routes: Organize's shapes and sandbox rules over its own saved
folder and scan. Every route is a plain ``def``, so a hung mount never blocks the loop."""

from anyio import from_thread
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.orm import Session

from app.api.utils import (
    batch_paths,
    cached_folder,
    check_batch,
    folder_files,
    media_response,
    sandboxed_file,
    saved_root,
    thumbnail_response,
    video_only,
)
from app.database import get_db
from app.models.settings import get_setting, set_setting
from app.queue import enqueue_threadsafe
from app.schemas import (
    AudioDetectBody,
    AudioDetectResult,
    AudioTracksApplyBody,
    AudioTracksApplyResult,
    OrganizeDetailsBody,
    OrganizeDetailsResult,
    OrganizeFile,
    OrganizeFolder,
    OrganizeRoot,
    OrganizeRootBody,
    OrganizeScanState,
    OrganizeStreamBody,
)
from app.services import (
    audio_sample,
    audio_tracks_job,
    language_detect,
    organize_files,
    stream_cache,
    translate_packs,
)
from app.services.audio_mix import with_normalized_languages
from app.services.organize_scan import TreeScan
from app.services.sandbox_common import resolve_inside, validate_root

router = APIRouter(prefix="/audio-controls", tags=["audio-controls"])

_ROOT_KEY = "audio_controls_root"
_scan = TreeScan()


def _root(db: Session) -> str:
    return saved_root(db, _ROOT_KEY)


def _servable(db: Session, path: str) -> str:
    return sandboxed_file(_root(db), path)


@router.get("/root", response_model=OrganizeRoot)
def read_root(db: Session = Depends(get_db)):
    return OrganizeRoot(root=get_setting(db, _ROOT_KEY, "") or None)


@router.put("/root", response_model=OrganizeRoot)
def write_root(body: OrganizeRootBody, db: Session = Depends(get_db)):
    root = validate_root(body.path)
    set_setting(db, _ROOT_KEY, root)
    _scan.invalidate()
    return OrganizeRoot(root=root)


@router.post("/scan", response_model=OrganizeScanState)
def start_scan(force: bool = False, db: Session = Depends(get_db)):
    """Scan the folder. Without ``force`` a finished scan of the same folder stays readable
    until this one replaces it (``refreshing``)."""
    _scan.start(_root(db), force=force)
    return _scan.state()


@router.get("/scan", response_model=OrganizeScanState)
def read_scan(db: Session = Depends(get_db)):
    _root(db)
    return _scan.state()


@router.get("/folder", response_model=OrganizeFolder)
def read_folder(path: str, db: Session = Depends(get_db)):
    root = _root(db)
    return OrganizeFolder(**cached_folder(_scan, root, resolve_inside(root, path)))


@router.get("/files", response_model=list[OrganizeFile])
def read_files(path: str, db: Session = Depends(get_db)):
    """The videos directly in a folder."""
    root = _root(db)
    return [f for f in folder_files(resolve_inside(root, path)) if f["kind"] == "video"]


@router.post("/details", response_model=OrganizeDetailsResult)
def read_details(body: OrganizeDetailsBody, db: Session = Depends(get_db)):
    """Duration, size, codec and audio tracks of the given files."""
    check_batch(body.paths)
    paths = batch_paths(_root(db), body.paths)
    found = organize_files.get_details(paths)
    details = {path: with_normalized_languages(d) for path, d in found.items()}
    return OrganizeDetailsResult.model_validate({"details": details})


@router.get("/thumbnail")
def read_thumbnail(path: str, db: Session = Depends(get_db)):
    return thumbnail_response(_servable(db, path))


@router.get("/file")
def read_file(path: str, db: Session = Depends(get_db)):
    """A media file in the folder, with Range support."""
    return media_response(_servable(db, path))


@router.post("/stream/prepare")
def stream_prepare(body: OrganizeStreamBody, db: Session = Depends(get_db)):
    """``POST /stream/prepare`` for a video in the folder (same response)."""
    return stream_cache.start_prepare(video_only(_servable(db, body.path)), body.plays_hev1)


@router.get("/stream/prepare-status")
def stream_status(path: str, db: Session = Depends(get_db), plays_hev1: bool = True):
    """``GET /stream/prepare-status`` for a video in the folder (same response)."""
    return stream_cache.needs_prepare(video_only(_servable(db, path)), plays_hev1)


@router.get("/sample", response_class=Response, responses={200: {"content": {"audio/mpeg": {}}}})
def read_sample(
    request: Request, path: str, track: int = Query(ge=0), db: Session = Depends(get_db)
):
    """A short MP3 of one audio track of a video in the folder, made on the fly and not stored.

    A file of up to a minute is sampled whole, a longer one for 20 seconds from 30% in, or from the
    first sound when that stretch is silent. Tracks are numbered from 0 in file order.
    ``X-Sample-Silent`` is ``1`` only when the whole track is silent. Two are made at a time and a
    request that hangs up ends its own; 503 when it waited too long for a turn."""
    real = video_only(_servable(db, path))
    try:
        content, silent = audio_sample.sample_track(
            real, track, gone=lambda: from_thread.run(request.is_disconnected)
        )
    except audio_sample.SampleBusy as e:
        raise HTTPException(503, str(e)) from e
    except audio_sample.SampleError as e:
        raise HTTPException(422, str(e)) from e
    headers = {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Sample-Silent": "1" if silent else "0",
    }
    return Response(content, media_type="audio/mpeg", headers=headers)


@router.post("/detect", response_model=AudioDetectResult)
def detect_languages(request: Request, body: AudioDetectBody, db: Session = Depends(get_db)):
    """Suggest the spoken language of up to ten audio tracks of videos in the folder.

    Each is heard for 30 seconds from 30% in, a shorter file whole. Nothing is written. A track
    with no speech there, or one that cannot be read, answers ``null``. 409 when the language
    detection model is not installed; 503 when it waited too long for a turn."""
    root = _root(db)
    items = [(item, video_only(sandboxed_file(root, item.path))) for item in body.items]
    if not translate_packs.is_installed(translate_packs.language_model()):
        raise HTTPException(
            409,
            "The language detection model is not installed. Install it in Settings → AI Models",
        )

    def gone() -> bool:
        return from_thread.run(request.is_disconnected)

    results = []
    for item, real in items:
        language, confidence = None, 0.0
        try:
            language, confidence = language_detect.detect(real, item.track, gone)
        except audio_sample.SampleBusy as e:
            raise HTTPException(503, "Other tracks are still being checked. Try again") from e
        except audio_sample.SampleCancelled as e:
            raise HTTPException(422, str(e)) from e
        except audio_sample.SampleError:
            pass  # a track that cannot be read names no language
        except language_detect.DetectError as e:
            raise HTTPException(422, str(e)) from e
        results.append(
            {"path": item.path, "track": item.track, "language": language, "confidence": confidence}
        )
    return {"results": results}


@router.post("/apply", response_model=AudioTracksApplyResult)
def apply_changes(body: AudioTracksApplyBody, db: Session = Depends(get_db)):
    """Queue a job that changes the audio tracks of videos in the folder, in place.

    A file listed twice is changed once, as first listed. 409 while another job or download
    is working on one of the files."""
    root = _root(db)
    changes: dict[str, dict] = {}
    for change in body.files:
        real = video_only(sandboxed_file(root, change.path))
        changes.setdefault(real, {**change.model_dump(), "path": real})
    try:
        job_id = audio_tracks_job.create_job(db, list(changes.values()))
    except audio_tracks_job.FilesBusy as e:
        raise HTTPException(409, str(e)) from e
    enqueue_threadsafe(job_id, audio_tracks_job.run_audio_tracks_job, job_id)
    return {"job_id": job_id}
