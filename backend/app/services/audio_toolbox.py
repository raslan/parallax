"""Audio Toolbox: fix one or more audio files with a stackable set of
operations — trim, channel fix, two-pass EBU R128 loudness normalisation.

Structurally mirrors `services/toolbox.py` (the video Toolbox job runner) with
every video concern removed. Pure command builders live at the top and are
unit-tested without touching ffmpeg or the DB.
"""

import concurrent.futures as _cf
import contextlib
import json
import logging
import os
import queue as _queue
import re
import subprocess
import tempfile
from collections.abc import Callable, Sequence
from functools import partial

from app.database import SessionLocal
from app.models.audio_file import AudioFile
from app.models.job import Job, JobStatus
from app.models.settings import get_setting
from app.services import audio_cover, audio_scanner, audio_tags, file_props, media_length
from app.services.audio_compressor import _has_encoder, _rescan_after_compress
from app.services.audio_repair import REPAIR_FILTER, REPAIR_INPUT, lost_to_format_change
from app.services.common import (
    arm_cancel,
    clear_cancel,
    fail_job,
    failure_message,
    kill_on_cancel,
    log,
    now,
    output_name_taken,
    replace_source,
    should_cancel,
    temp_sibling_path,
    unwritable_folder,
    version_of,
)
from app.services.job_files import InFlight
from app.services.originals import keep_aside

logger = logging.getLogger(__name__)

LOUDNORM_TARGET = "I=-16:TP=-1.5:LRA=11"
CHANNEL_OPS = ("mono", "downmix_stereo", "left_to_both", "right_to_both")

# lossy source codec -> (preferred encoder, fallback encoder, fallback bitrate
# when the source bitrate is unknown). Codecs without a bitrate are handled separately.
_LOSSY_ENCODERS: dict[str, tuple[str, str, str]] = {
    "aac": ("libfdk_aac", "aac", "192k"),
    "mp3": ("libmp3lame", "libmp3lame", "192k"),
    "mp2": ("mp2", "mp2", "192k"),
    "opus": ("libopus", "libopus", "128k"),
    "vorbis": ("libvorbis", "libvorbis", "160k"),
    "wmav1": ("wmav1", "wmav1", "192k"),
    "wmav2": ("wmav2", "wmav2", "192k"),
}
_NO_BITRATE_CODECS = ("flac", "alac", "adpcm_ms", "adpcm_ima_wav", "adpcm_ima_qt")
# What the second loudnorm pass takes; it fails on the rest, which garbage and silence measure.
_MEASURED = {
    "input_i": (-99, 0),
    "input_tp": (-99, 99),
    "input_lra": (0, 99),
    "input_thresh": (-99, 0),
    "target_offset": (-99, 99),
}


def _encoder_for_source(
    codec_name: str | None, bitrate_bps: int | None
) -> tuple[str, str | None] | None:
    """Resolve (encoder, bitrate_arg) for re-encoding a file back into its own codec, or None
    when there is no encoder for it: another codec would not match the file's type."""
    codec = (codec_name or "").lower()

    if codec.startswith("pcm_") or codec in _NO_BITRATE_CODECS:
        return codec, None
    if codec not in _LOSSY_ENCODERS:
        return None

    preferred, fallback, fallback_bitrate = _LOSSY_ENCODERS[codec]
    encoder = preferred if _has_encoder(preferred) else fallback

    if bitrate_bps and bitrate_bps > 0:
        bitrate_arg = f"{round(bitrate_bps / 1000)}k"
    else:
        bitrate_arg = fallback_bitrate
    return encoder, bitrate_arg


def _format_args(stream: dict) -> list[str] | None:
    """The arguments that keep the source's sample rate and bit depth through a re-encode, from
    its ffprobe audio stream, or None when the depth cannot be written back.

    Left to itself ffmpeg takes both from the last filter: loudnorm can hand on 192 kHz, and
    makes 16-bit FLAC and ALAC come out as 24-bit."""
    codec = stream.get("codec_name")
    args = ["-ar", str(stream["sample_rate"])] if stream.get("sample_rate") else []
    if codec not in ("flac", "alac"):
        return args
    if stream.get("sample_fmt"):
        args += ["-sample_fmt", stream["sample_fmt"]]
    if int(stream.get("bits_per_raw_sample") or 0) > 24:
        if codec == "alac":  # ffmpeg's ALAC encoder stops at 24 bits
            return None
        args += ["-strict", "experimental"]  # what ffmpeg asks for to write 32-bit FLAC
    return args


def _parse_loudnorm_json(stderr_text: str) -> dict | None:
    """Pull the trailing JSON object ffmpeg's loudnorm prints with
    print_format=json. Scans from the last '{' that yields valid JSON."""
    starts = [m.start() for m in re.finditer(r"\{", stderr_text)]
    for start in reversed(starts):
        chunk = stderr_text[start:]
        end = chunk.rfind("}")
        while end != -1:
            try:
                data = json.loads(chunk[: end + 1])
            except ValueError:
                end = chunk.rfind("}", 0, end)
                continue
            if "input_i" in data:
                measured = {
                    "input_i": str(data["input_i"]),
                    "input_tp": str(data["input_tp"]),
                    "input_lra": str(data["input_lra"]),
                    "input_thresh": str(data["input_thresh"]),
                    "target_offset": str(data.get("target_offset", "0.0")),
                }
                accepted = all(
                    low <= float(measured[key]) <= high for key, (low, high) in _MEASURED.items()
                )
                return measured if accepted else None
            end = chunk.rfind("}", 0, end)
    return None


def _loudnorm_filter(measured: dict | None) -> str:
    if not measured:
        return f"loudnorm={LOUDNORM_TARGET}"
    return (
        f"loudnorm={LOUDNORM_TARGET}"
        f":measured_I={measured['input_i']}"
        f":measured_TP={measured['input_tp']}"
        f":measured_LRA={measured['input_lra']}"
        f":measured_thresh={measured['input_thresh']}"
        f":offset={measured['target_offset']}"
        f":linear=true"
    )


def _build_audio_toolbox_cmd(
    src: str,
    out: str,
    *,
    duration: float,
    trim_start: float,
    trim_end: float,
    channel_op: str | None,
    normalize: bool,
    encoder: str,
    bitrate_arg: str | None,
    measured: dict | None,
    format_args: Sequence[str] = (),
    output_args: Sequence[str] = (),
    force_encode: bool = False,
    repair: bool = False,
) -> list[str]:
    reencode = force_encode or normalize or repair or channel_op is not None

    cmd: list[str] = ["ffmpeg", "-y", *(REPAIR_INPUT if repair else ())]
    if trim_start > 0:
        cmd += ["-ss", str(trim_start)]
    cmd += ["-i", src]

    # Only a trim from the end limits the length: with none, ffmpeg copies to the real end.
    if trim_end > 0:
        cmd += ["-t", str(duration - trim_start - trim_end)]

    cmd += ["-map", "0:a:0", *audio_tags.metadata_args(src, out), "-map_chapters", "0"]

    af: list[str] = []
    if repair:
        # The padding fills a damaged end, which has no later sound to fill up to.
        af += [REPAIR_FILTER, f"apad=whole_dur={duration - trim_start - trim_end}"]
    if channel_op == "left_to_both":
        af.append("pan=stereo|c0=c0|c1=c0")
    elif channel_op == "right_to_both":
        af.append("pan=stereo|c0=c1|c1=c1")
    if normalize:
        af.append(_loudnorm_filter(measured))
    if af:
        cmd += ["-af", ",".join(af)]

    if channel_op == "mono":
        cmd += ["-ac", "1"]
    elif channel_op == "downmix_stereo":
        cmd += ["-ac", "2"]

    if reencode:
        cmd += ["-c:a", encoder]
        if bitrate_arg:
            cmd += ["-b:a", bitrate_arg]
        cmd += format_args
    else:
        cmd += ["-c:a", "copy"]

    cmd += [*output_args, "-progress", "pipe:1", "-nostats", out]
    return cmd


def _measure_loudnorm(path: str, job_id: int | None = None, *, repair: bool = False) -> dict | None:
    """First loudnorm pass — analysis only. Returns the measured dict or None. With a `job_id`
    a cancel kills the analysis at once (the caller then sees the cancel and stops). `repair`
    measures what the second pass will hear of a damaged file."""
    analysis = f"loudnorm={LOUDNORM_TARGET}:print_format=json"
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-nostats",
        *(REPAIR_INPUT if repair else ()),
        "-i",
        path,
        "-af",
        f"{REPAIR_FILTER},{analysis}" if repair else analysis,
        "-f",
        "null",
        "-",
    ]
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        with kill_on_cancel(proc, job_id) if job_id is not None else contextlib.nullcontext():
            try:
                _out, stderr = proc.communicate(timeout=600)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.communicate()
                return None
    except (subprocess.SubprocessError, OSError):
        return None
    if job_id is not None and should_cancel(job_id):
        return None
    if proc.returncode != 0:
        logger.warning(
            "loudnorm measure pass failed (ffmpeg exit %s) for %s — falling back to dynamic pass",
            proc.returncode,
            path,
        )
        return None
    return _parse_loudnorm_json(stderr or "")


def _safe_remove(path: str) -> None:
    try:
        os.remove(path)
    except OSError:
        pass


def _toolbox_fix_one(
    src: str,
    settings: dict,
    keep_original: bool,
    job_id: int,
    progress_cb: Callable[[float], None] | None = None,
    note_cb: Callable[[str], None] | None = None,
) -> tuple[bool, str | None]:
    if should_cancel(job_id):
        return False, "Cancelled"
    if not os.path.isfile(src):
        return False, "Source file missing"
    if reason := unwritable_folder(src):
        return False, reason
    version = version_of(src)

    db = SessionLocal()
    try:
        row = db.query(AudioFile).filter(AudioFile.path == src).first()
        bitrate_bps = row.bitrate if row else None
        duration = float(row.duration or 0.0) if row else 0.0
    finally:
        db.close()

    channel_op = settings.get("channel_op")
    normalize = bool(settings.get("normalize"))
    trim_start = float(settings.get("trim_start") or 0.0)
    trim_end = float(settings.get("trim_end") or 0.0)
    trimming = trim_start > 0 or trim_end > 0
    to_m4a = bool(settings.get("to_m4a"))
    repair = bool(settings.get("repair_audio"))
    ext = os.path.splitext(src)[1]
    reencoding = normalize or repair or channel_op is not None

    stream: dict = {}
    if reencoding or to_m4a or trimming or ext.lower() in (".m4a", ".m4b"):
        # Read from the file: the catalogue has no sample format or bit depth.
        stream = next(iter(audio_scanner.probe_audio(src).get("streams") or []), {})
    codec = stream.get("codec_name")
    # A copied FLAC cut keeps the source's length in its header. Encoding it again loses nothing.
    reencoding = reencoding or (trimming and codec == "flac")
    final = src
    if to_m4a:
        if codec != "opus" or ext.lower() not in (".opus", ".ogg", ".oga"):
            return False, "Only an .opus or .ogg file with Opus audio can be repackaged to M4A"
        ext = ".m4a"
        final = os.path.splitext(src)[0] + ext
        if taken := output_name_taken(src, final):
            return False, taken

    if repair and (codec or "").startswith(("pcm_", "mp2")):
        # These decode any bytes, so damage plays as noise and no hole is left to fill.
        kind = "MP2" if codec == "mp2" else "uncompressed"
        return False, (
            f"Damage in {kind} audio cannot be told apart from sound, so it cannot be repaired "
            "and the file was left unchanged"
        )

    if trimming or to_m4a or repair:
        # The catalogue's length can be a header guess; a cut is only ever sized from the packets.
        duration = media_length.packet_length(src, job_id=job_id)
        if should_cancel(job_id):
            return False, "Cancelled"
        if duration is None:
            return False, "Could not read the file's length, so nothing was changed"
        if duration - trim_start - trim_end <= 0:
            return False, f"The trim is longer than the file ({duration:.0f} s)"

    encoder, bitrate_arg, format_args = "copy", None, []
    if reencoding:
        if not codec:
            return False, "Could not read the file's audio format, so nothing was changed"
        chosen = _encoder_for_source(codec, bitrate_bps)
        format_args = _format_args(stream)
        if chosen is None or format_args is None:
            depth = f"{stream.get('bits_per_raw_sample')}-bit " if chosen else ""
            return False, f"Cannot write {depth}{codec} audio, so the file was left unchanged"
        encoder, bitrate_arg = chosen
    measured = _measure_loudnorm(src, job_id, repair=repair) if normalize else None
    if should_cancel(job_id):
        return False, "Cancelled"

    tmp = temp_sibling_path(src, ext, "compressing")  # watcher skips `.compressing*`
    cmd = _build_audio_toolbox_cmd(
        src,
        tmp,
        duration=duration,
        trim_start=trim_start,
        trim_end=trim_end,
        channel_op=channel_op,
        normalize=normalize,
        encoder=encoder,
        bitrate_arg=bitrate_arg,
        measured=measured,
        format_args=format_args,
        output_args=audio_tags.container_args(codec, tmp),
        force_encode=reencoding,
        repair=repair,
    )

    err_fd, err_path = tempfile.mkstemp(suffix=".log", prefix="audiotoolbox_")
    proc = None
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=err_fd, text=True)
        os.close(err_fd)
        err_fd = -1
        # The watchdog kills a silent ffmpeg on cancel; the loop then ends at EOF.
        with kill_on_cancel(proc, job_id):
            for line in iter(proc.stdout.readline, ""):
                if should_cancel(job_id):
                    proc.kill()
                    break
                line = line.strip()
                if line.startswith("out_time_ms=") and duration > 0 and progress_cb:
                    try:
                        ms = int(line.split("=", 1)[1])
                        if ms > 0:
                            progress_cb(min(ms / 1_000_000 / duration, 0.99))
                    except (ValueError, IndexError):
                        pass
            proc.wait()
        if should_cancel(job_id):
            _safe_remove(tmp)
            _safe_remove(err_path)
            return False, "Cancelled"
        if proc.returncode != 0:
            with open(err_path, errors="replace") as fh:
                stderr_text = fh.read()[-512:]
            _safe_remove(tmp)
            _safe_remove(err_path)
            return False, stderr_text or f"ffmpeg exit {proc.returncode}"
        problem = lost_to_format_change(err_path)
        _safe_remove(err_path)
        if problem:
            _safe_remove(tmp)
            return False, problem

        if trimming or to_m4a or repair:
            written = media_length.packet_length(tmp, job_id=job_id)
            if should_cancel(job_id):
                _safe_remove(tmp)
                return False, "Cancelled"
            what = "trimmed" if trimming else "new"
            problem = media_length.trim_mismatch(duration, written, trim_start, trim_end, what=what)
        else:
            problem = media_length.cut_short(src, tmp, job_id=job_id)
            if should_cancel(job_id):
                problem = "Cancelled"
        if problem:
            _safe_remove(tmp)
            return False, problem

        # Tags first: the pictures then go into the same ID3 block.
        for note in [
            *audio_tags.copy_id3(src, tmp),
            *audio_tags.copy_custom_tags(src, tmp),
            *audio_cover.copy_pictures(src, tmp),
        ]:
            if note_cb:
                note_cb(note)
        file_props.copy_props(src, tmp)  # keep dates, mode, xattrs: not a "new" file to other apps
        move_aside = partial(keep_aside, SessionLocal, "audio") if keep_original else None
        if taken := replace_source(tmp, src, final, move_aside, version):
            return False, taken

        if final != src:
            _rescan_after_compress(src, final, ext)
            return True, None
        db = SessionLocal()
        try:
            row = db.query(AudioFile).filter(AudioFile.path == src).first()
            if row is not None:
                row.compressed_at = now()
                db.commit()
                audio_scanner.rescan_audio_file(db, row)
        finally:
            db.close()
        return True, None
    except Exception as exc:  # noqa: BLE001 - report, don't crash the job
        if err_fd != -1:
            try:
                os.close(err_fd)
            except OSError:
                pass
        if proc:
            try:
                proc.kill()
                proc.wait()
            except Exception:
                pass
        _safe_remove(tmp)
        _safe_remove(err_path)
        return False, str(exc)


def run_audio_toolbox_job(
    job_id: int, file_ids: list[int], settings: dict, keep_original: bool
) -> None:
    """Job body: apply the toolbox ops to every file in `file_ids`.

    Progress is reported on the 0–100 scale (like `toolbox.py` /
    `audio_compressor.py`): each in-flight file folds its own fractional ffmpeg
    progress into the aggregate, and `job.current_file` names whichever file(s)
    are being worked on right now.
    """
    db = SessionLocal()
    job = None
    try:
        job = db.get(Job, job_id)
        if job is None:
            return
        job.status = JobStatus.RUNNING
        job.started_at = now()
        paths: list[str] = [
            r.path for r in db.query(AudioFile).filter(AudioFile.id.in_(file_ids)).all()
        ]
        job.total_files = len(paths)
        db.commit()
        try:
            n_concurrent = max(1, int(get_setting(db, "max_concurrent_audio_transcodes", "1")))
        except (TypeError, ValueError):
            n_concurrent = 1

        total = len(paths)
        results: list[dict] = []
        in_flight_files = InFlight(job_id)
        # Filled by the worker threads, written to the job log by the runner's own session.
        notes: _queue.SimpleQueue[tuple[str, str]] = _queue.SimpleQueue()

        arm_cancel(job_id)

        def do_one(path: str) -> dict:
            fname = os.path.basename(path)
            notes.put(("info", f"Fixing: {fname}"))
            ok, err = _toolbox_fix_one(
                path,
                settings,
                keep_original,
                job_id,
                progress_cb=in_flight_files.start(path),
                note_cb=lambda note: notes.put(("warning", f"{fname}: {note}")),
            )
            final = os.path.splitext(path)[0] + ".m4a" if settings.get("to_m4a") else path
            in_flight_files.finish(path, ok, err, final)
            return {"path": path, "ok": ok, "error": err}

        def write_notes() -> None:
            while not notes.empty():
                level, message = notes.get()
                log(db, job_id, message, level)

        def flush_to_db() -> None:
            write_notes()
            in_flight, active_names = in_flight_files.now()
            processed = len(results)
            pct = (processed + in_flight) / total * 100 if total else 100.0
            job.progress = min(pct, 99.0)
            job.processed_files = processed
            broken = [r for r in results if not r["ok"] and r["error"] != "Cancelled"]
            if broken:
                job.error = failure_message(
                    [(os.path.basename(r["path"]), r["error"] or "Unknown error") for r in broken]
                )
            job.current_file = " · ".join(active_names) if active_names else None
            db.commit()

        try:
            with _cf.ThreadPoolExecutor(max_workers=n_concurrent) as pool:
                future_map = {pool.submit(do_one, p): p for p in paths}
                pending = set(future_map)
                while pending:
                    done, pending = _cf.wait(pending, timeout=2.0)
                    if should_cancel(job_id):
                        for f in pending:
                            f.cancel()
                        _cf.wait(pending)
                        pending = set()
                    for fut in done:
                        try:
                            result = fut.result()
                        except _cf.CancelledError:
                            continue
                        except Exception as exc:  # noqa: BLE001
                            # One file blowing up costs only itself (see run_compress_job).
                            result = {
                                "path": future_map[fut],
                                "ok": False,
                                "error": str(exc) or type(exc).__name__,
                            }
                            in_flight_files.finish(result["path"], False, result["error"], None)
                        results.append(result)
                        fname = os.path.basename(result["path"])
                        if result["ok"]:
                            notes.put(("info", f"Done: {fname}"))
                        elif result["error"] != "Cancelled":
                            notes.put(("error", f"Failed: {fname} — {result['error']}"))
                    flush_to_db()
        finally:
            clear_cancel(job_id)

        cancelled = should_cancel(job_id) or any(r["error"] == "Cancelled" for r in results)
        failed = [r for r in results if not r["ok"] and r["error"] != "Cancelled"]
        job.status = (
            JobStatus.CANCELLED
            if cancelled
            else JobStatus.FAILED
            if failed and not any(r["ok"] for r in results)
            else JobStatus.COMPLETED
        )
        job.finished_at = now()
        job.progress = 100.0
        job.processed_files = len(results)
        job.current_file = None
        existing = json.loads(job.settings) if job.settings else {}
        existing["results"] = results
        job.settings = json.dumps(existing)
        if failed:
            job.error = failure_message(
                [(os.path.basename(r["path"]), r["error"] or "Unknown error") for r in failed]
            )
        db.commit()
        write_notes()
        verdict = "cancelled" if cancelled else "complete"
        succeeded = sum(r["ok"] for r in results)
        log(
            db,
            job_id,
            f"Audio Toolbox fix {verdict} — {succeeded} succeeded, {len(failed)} failed",
        )
    except Exception as exc:
        fail_job(db, job, exc)
    finally:
        db.close()
