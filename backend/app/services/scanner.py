import concurrent.futures as _cf
import contextlib
import json
import os
import subprocess
from datetime import UTC, datetime

from app.database import SessionLocal
from app.models.file import File, FileStatus
from app.models.job import Job, JobLog, JobStatus, JobType
from app.models.library import Library
from app.models.settings import get_setting
from app.services import thumb_warm, thumbs
from app.services.common import (
    arm_cancel,
    clear_cancel,
    enter_scan_guard,
    fail_job,
    in_ignored_dir,
    is_ignored_dir,
    is_ignored_media_name,
    should_cancel,
    unchanged_since_scan,
)
from app.services.date_reader import CONTAINER_CREATION_TAGS, collect, content_date

VIDEO_EXTENSIONS = {
    ".mp4",
    ".mkv",
    ".avi",
    ".mov",
    ".wmv",
    ".flv",
    ".webm",
    ".m4v",
    ".mpg",
    ".mpeg",
    ".ts",
    ".m2ts",
    ".mts",
    ".vob",
    ".3gp",
    ".ogv",
    ".rmvb",
    ".divx",
}


def _now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def probe_file(path: str) -> dict:
    """Run ffprobe and return stream info dict, or {} on failure."""
    try:
        result = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "stream=index,codec_name,codec_type,duration,bit_rate,width,height,"
                "r_frame_rate,sample_rate,channels,channel_layout"
                ":stream_tags=language,title,BPS,mimetype,creation_time,date,encoded_date"
                ":stream_disposition=default,forced,attached_pic",
                "-show_entries",
                # `format_tags` is the section that returns the container's tags; `tags` listed
                # inside `format=` returns none, so a downloader's DATE tag was never read.
                "format=size,duration,bit_rate,format_name:format_tags",
                "-of",
                "json",
                path,
            ],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        if result.returncode != 0:
            return {}
        return json.loads(result.stdout)
    except Exception:
        return {}


def grab_frame(
    file_path: str, out_path: str, duration: float | None = None, width: int = 320
) -> bool:
    try:
        if duration is None:
            data = probe_file(file_path)
            fmt = data.get("format", {})
            if fmt.get("duration"):
                duration = float(fmt["duration"])
            elif data.get("streams"):
                for s in data["streams"]:
                    if s.get("duration"):
                        duration = float(s["duration"])
                        break

        seek = str(max(0, (duration or 60) * 0.1))

        result = subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-ss",
                seek,
                "-i",
                file_path,
                "-vframes",
                "1",
                "-vf",
                f"scale={width}:-1",
                "-q:v",
                "5",
                out_path,
            ],
            capture_output=True,
            timeout=30,
            check=False,
        )
        return result.returncode == 0 and os.path.exists(out_path)
    except Exception:
        return False


def forget_estimators_if_changed(file_obj: File, meta: dict) -> None:
    """A file whose bytes changed (another size or date than its row records) is measured again by
    Compression Estimators, so its stored measurement goes. Call before the row takes `meta`."""
    changed = meta["size"] != file_obj.size or meta["file_mtime"] != file_obj.file_mtime
    if file_obj.estimator_version is not None and changed:
        file_obj.qp_mean = file_obj.packet_share = file_obj.estimator_version = None


# The File columns a probe fills in. One list for the scan, `rescan_file` and the watcher, so a new
# probed column cannot be added to one and forgotten in another.
PROBED_COLUMNS = (
    "duration",
    "codec_name",
    "video_bitrate",
    "file_width",
    "file_height",
    "file_fps",
    "container",
    "audio_tracks",
    "subtitle_tracks",
    "attachment_count",
)


def is_cover_art(stream: dict) -> bool:
    """True for a cover picture ffprobe lists as a video stream: an MP4 or MP3-style attached
    picture (`attached_pic`), or a Matroska attachment (`cover.jpg`), which ffprobe reports as a
    plain mjpeg or png video stream flagged only by its MIMETYPE tag (`attached_pic` is 0)."""
    if (stream.get("disposition") or {}).get("attached_pic"):
        return True
    tags = {str(k).lower(): v for k, v in (stream.get("tags") or {}).items()}
    return str(tags.get("mimetype", "")).startswith("image/")


def _int_or_none(value) -> int | None:
    try:
        return int(value)
    except (ValueError, TypeError):
        return None


def _track(s: dict, kind: str) -> dict:
    tags = s.get("tags") or {}
    disp = s.get("disposition") or {}
    track = {
        "index": s.get("index"),
        "codec": s.get("codec_name"),
        "language": tags.get("language"),
        "title": tags.get("title"),
        "default": bool(disp.get("default")),
    }
    if kind == "audio":
        track["channels"] = _int_or_none(s.get("channels"))
        track["layout"] = s.get("channel_layout")
        track["sample_rate"] = _int_or_none(s.get("sample_rate"))
        # MKV writers rarely set the stream's own bit_rate; the muxer's BPS tag stands in.
        track["bitrate"] = _int_or_none(s.get("bit_rate")) or _int_or_none(tags.get("BPS"))
    else:
        track["forced"] = bool(disp.get("forced"))
    return track


def probe_metadata(path: str) -> dict:
    """Probe a video file and return a flat dict of File-column values.

    Shared by `rescan_file`, `scan_library`, and `fs_watcher.py` so the
    ffprobe-field-mapping logic (and its edge cases — fraction fps, missing
    creation_time, etc.) lives in exactly one place. Does not touch the DB;
    callers assign the returned values onto their own `File` row.
    """
    result: dict = {
        "size": None,
        "duration": None,
        "codec_name": None,
        "video_bitrate": None,
        "file_width": None,
        "file_height": None,
        "file_fps": None,
        "container": None,
        "audio_tracks": None,
        "subtitle_tracks": None,
        "attachment_count": None,
        # False means ffprobe failed outright — callers updating an existing
        # row should leave the metadata fields above untouched rather than
        # null them out over a transient probe failure.
        "probe_ok": False,
    }

    try:
        result["size"] = os.stat(path).st_size
    except OSError:
        pass

    data = probe_file(path)
    if data:
        result["probe_ok"] = True
        fmt = data.get("format", {})
        streams = data.get("streams", [])
        if fmt.get("duration"):
            result["duration"] = float(fmt["duration"])
        if fmt.get("size"):
            result["size"] = int(fmt["size"])
        if fmt.get("format_name"):
            result["container"] = fmt["format_name"]
        audio = [_track(s, "audio") for s in streams if s.get("codec_type") == "audio"]
        subs = [_track(s, "subtitle") for s in streams if s.get("codec_type") == "subtitle"]
        result["audio_tracks"] = json.dumps(audio)
        result["subtitle_tracks"] = json.dumps(subs)
        # A cover picture is an attachment of the file even though ffprobe lists it as video.
        result["attachment_count"] = sum(
            1 for s in streams if s.get("codec_type") == "attachment" or is_cover_art(s)
        )
        # The video is the first real video stream: cover art is not the picture.
        # A probe with no stream typed "video" falls back to the first stream, as before.
        video = [s for s in streams if s.get("codec_type") == "video"] or streams
        video = [s for s in video if not is_cover_art(s)] or video
        if video:
            s = video[0]
            if s.get("codec_name"):
                result["codec_name"] = s["codec_name"]
            br = s.get("bit_rate") or fmt.get("bit_rate")
            if br:
                try:
                    result["video_bitrate"] = int(br)
                except (ValueError, TypeError):
                    pass

            result["file_width"] = s.get("width")
            result["file_height"] = s.get("height")

            raw_fps = s.get("r_frame_rate") or ""
            try:
                if "/" in raw_fps:
                    num, den = raw_fps.split("/")
                    result["file_fps"] = round(int(num) / int(den), 3) if int(den) else None
                elif raw_fps:
                    result["file_fps"] = float(raw_fps)
            except (ValueError, TypeError):
                # "N/A" or other junk: no frame rate, not a failed probe of the whole file.
                result["file_fps"] = None

    # Every creation-type tag on the container and its streams; the oldest valid one is the
    # content date (junk like zeroed MP4 dates is ignored), else the file's mtime.
    tag_sets = [data.get("format", {}).get("tags")] if data else []
    tag_sets += [s.get("tags") for s in data.get("streams", [])] if data else []
    found = [v for tags in tag_sets for v in collect(tags, CONTAINER_CREATION_TAGS)]
    # Raises OSError if the file vanished mid-probe — deliberately: Organize reads that as "no
    # details" and the scan / watcher isolate it per file (one bad file costs only itself).
    file_mtime = os.path.getmtime(path)

    result["file_mtime"] = file_mtime
    result["file_date"] = content_date(found) or file_mtime
    return result


def rescan_file(db, file_obj: File) -> None:
    """Re-probe metadata for one file already in the DB (its thumbnail is made again when viewed).

    Used right after something changes a file's bytes in place (Compress, Toolbox,
    restoring from _originals/) so the record reflects the new file immediately
    instead of waiting on the filesystem watcher's debounce to notice. Does not
    touch `status` — callers that need to reset it (e.g. restore) do so
    themselves.
    """
    path = file_obj.path
    meta = probe_metadata(path)
    forget_estimators_if_changed(file_obj, meta)
    if meta["size"] is not None:
        file_obj.size = meta["size"]
    if meta["probe_ok"]:
        # Deliberately excludes file_mtime/file_date: rewriting the file
        # in-place (Compress, Toolbox, restore) changes the OS mtime for real,
        # but re-reading it here would make "File added" jump to whenever
        # Parallax last re-encoded the file instead of staying at the value
        # from the original scan — not what that filter is for.
        for key in PROBED_COLUMNS:
            setattr(file_obj, key, meta[key])

    file_obj.scanned_at = _now()
    thumbs.forget_failure("video", file_obj.id)
    db.commit()


def _find_video_files(library_path: str) -> list[str]:
    paths = []
    for root, dirs, files in os.walk(library_path):
        dirs[:] = [d for d in dirs if not is_ignored_dir(d)]
        for name in files:
            if is_ignored_media_name(name):
                continue
            if os.path.splitext(name)[1].lower() in VIDEO_EXTENSIONS:
                paths.append(os.path.join(root, name))
    return sorted(paths)


def _log(db, job_id: int, message: str, level: str = "info"):
    db.add(JobLog(job_id=job_id, message=message, level=level))
    db.commit()


def scan_library(library_id: int, full: bool = False):
    """Background task: discover files and probe metadata. A refresh keeps the metadata of a file
    whose size and date are unchanged; `full` probes every file again."""
    db = SessionLocal()
    job = None
    scan_guard = contextlib.ExitStack()
    try:
        library: Library = db.get(Library, library_id)
        if not library:
            return

        job = Job(
            type=JobType.SCAN,
            status=JobStatus.RUNNING,
            library_id=library_id,
            started_at=_now(),
        )
        db.add(job)
        db.commit()
        db.refresh(job)

        # An unmounted drive or a removed bind mount would look like "every file was deleted" and
        # the prune at the end would wipe the library's rows (and every hash / pHash / shared
        # audio value extracted for them). Fail loudly instead.
        if not os.path.isdir(library.path):
            fail_job(db, job, FileNotFoundError(f"Library folder not found: {library.path}"))
            return

        # The filesystem watcher leaves this library alone until we finish — see
        # common.library_scan_active. Registered before the row snapshot below.
        enter_scan_guard(scan_guard, db, job, "video", library_id)

        _log(db, job.id, f"Scanning library: {library.path}")
        video_paths = _find_video_files(library.path)

        # File walk is done — check cancellation and library existence before
        # entering the slow per-file loop (library may have been deleted during walk)
        db.expire_all()
        if db.get(Library, library_id) is None:
            job.status = JobStatus.CANCELLED
            job.error = "Library was deleted"
            job.finished_at = _now()
            db.commit()
            return

        arm_cancel(job.id)
        if should_cancel(job.id):
            job.status = JobStatus.CANCELLED
            job.finished_at = _now()
            db.commit()
            _log(db, job.id, "Scan cancelled")
            clear_cancel(job.id)
            return

        job.total_files = len(video_paths)
        db.commit()
        _log(db, job.id, f"Found {len(video_paths)} video files")

        existing = {f.path: f for f in db.query(File).filter(File.library_id == library_id).all()}

        # Phase 1 (sequential, DB-only): make sure every discovered path has a
        # File row before any concurrent work starts, so worker threads below
        # never touch the ORM/session — they only ever get a plain (id, path).
        # New rows are batched into a single insert + single commit instead of
        # one round-trip per file — on a fresh library of thousands of files
        # this was previously the dominant cost, paid entirely before the
        # parallel probe/thumbnail phase could even start.
        new_paths = [p for p in video_paths if p not in existing]
        if new_paths:
            # One existence/cancellation check covering the whole batch insert,
            # not one per file — if the library is deleted in the narrow window
            # between this check and the commit below, FK enforcement
            # (PRAGMA foreign_keys=ON) rejects the insert and the scan fails
            # loudly via the outer except, rather than silently no-op'ing.
            db.expire_all()
            if db.get(Library, library_id) is None or should_cancel(job.id):
                job.status = JobStatus.CANCELLED
                job.finished_at = _now()
                db.commit()
                clear_cancel(job.id)
                return
            new_objs = [
                File(
                    library_id=library_id,
                    path=path,
                    filename=os.path.basename(path),
                    extension=os.path.splitext(path)[1].lower().lstrip("."),
                    status=FileStatus.UNKNOWN,
                )
                for path in new_paths
            ]
            db.add_all(new_objs)
            db.commit()
            for obj in new_objs:
                existing[obj.path] = obj

        if should_cancel(job.id):
            job.status = JobStatus.CANCELLED
            job.finished_at = _now()
            db.commit()
            _log(db, job.id, "Scan cancelled")
            clear_cancel(job.id)
            return

        by_id: dict[int, File] = {existing[p].id: existing[p] for p in video_paths}

        # Phase 2 (parallel, I/O-bound): ffprobe metadata per file. Thumbnail
        # generation deliberately does NOT happen here — it's the heaviest
        # per-file step (a real ffmpeg seek+decode) and isn't needed until
        # something actually looks at the file, so it's deferred to first
        # request (see thumbs.get, used by GET /files/{id}/thumbnail).
        # subprocess.run releases the GIL while ffprobe is running, so a small
        # thread pool still parallelizes real wall-clock work — same pattern
        # (and same setting) as duplicates.py's pHash extraction.
        # A file whose size and date are what the last probe saw keeps its metadata: a rescan
        # then costs a stat per file, not an ffprobe. A failed probe (no duration) is retried.
        work_items = [
            (fid, f.path)
            for fid, f in by_id.items()
            if full or f.duration is None or not unchanged_since_scan(f, f.path)
        ]
        job.total_files = len(work_items)
        db.commit()
        n_concurrent = max(1, int(get_setting(db, "scan_prefetch", "4")))

        def _scan_one(file_id: int, path: str) -> tuple[int, dict | None, str | None]:
            try:
                return file_id, probe_metadata(path), None
            except Exception as exc:
                return file_id, None, str(exc)

        was_cancelled = False
        completed = 0
        with _cf.ThreadPoolExecutor(max_workers=n_concurrent) as pool:
            pending = {pool.submit(_scan_one, fid, path) for fid, path in work_items}

            while pending:
                done, pending = _cf.wait(pending, timeout=2.0)

                if should_cancel(job.id):
                    was_cancelled = True
                    for fut in pending:
                        fut.cancel()
                    _cf.wait(pending)
                    pending = set()

                for fut in done:
                    try:
                        fid, meta, err = fut.result()
                    except _cf.CancelledError:
                        continue
                    if meta is None:
                        _log(db, job.id, f"Failed to scan {by_id[fid].filename}: {err}", "warning")
                    else:
                        file_obj = by_id[fid]
                        forget_estimators_if_changed(file_obj, meta)
                        if meta["size"] is not None:
                            file_obj.size = meta["size"]
                        if meta["probe_ok"]:
                            for key in PROBED_COLUMNS:
                                setattr(file_obj, key, meta[key])
                        file_obj.file_mtime = meta["file_mtime"]
                        file_obj.file_date = meta["file_date"]
                        file_obj.scanned_at = _now()
                    completed += 1

                job.processed_files = completed
                job.progress = completed / len(work_items) * 100 if work_items else 100.0
                db.commit()

        if was_cancelled:
            job.status = JobStatus.CANCELLED
            job.finished_at = _now()
            db.commit()
            _log(db, job.id, "Scan cancelled")
            clear_cancel(job.id)
            return

        clear_cancel(job.id)

        for path, file_obj in existing.items():
            if not os.path.exists(path) or in_ignored_dir(library.path, path):
                thumbs.drop("video", file_obj.id)
                db.delete(file_obj)
        db.commit()

        library.last_scanned_at = _now()
        job.status = JobStatus.COMPLETED
        job.finished_at = _now()
        job.progress = 100.0
        db.commit()
        _log(db, job.id, "Scan complete")
        thumb_warm.enqueue("video", library_id)

    except Exception as e:
        fail_job(db, job, e)
    finally:
        scan_guard.close()
        db.close()
