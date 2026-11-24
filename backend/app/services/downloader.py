"""yt-dlp download service.

Manages yt-dlp subprocesses for downloading videos.  All blocking I/O
runs in a thread via asyncio.to_thread so the FastAPI event loop stays
responsive.
"""

import asyncio
import json
import logging
import os
import re
import select
import shlex
import signal
import subprocess
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import urlsplit

from app.config import DATA_DIR
from app.database import SessionLocal
from app.models.download import Download, DownloadStatus
from app.services.common import now
from app.services.download_common import (
    AUDIO_CONTAINERS as _AUDIO_CONTAINERS,
)
from app.services.download_common import (
    ProcessGroup,
    ResizableSemaphore,
    cookies_to_tempfile,
    install_binary,
    parse_impersonate_targets,
    probe_version,
    resolve_binary,
)
from app.services.download_common import (
    format_selector as _format_selector,
)
from app.services.download_common import (
    format_sort as _format_sort,
)
from app.services.hls_unmask import UnmaskServer

# ---------------------------------------------------------------------------
# Module-level state
# ---------------------------------------------------------------------------

logger = logging.getLogger(__name__)

_STALL_TIMEOUT = 300  # seconds of zero stdout output before a subprocess is considered hung
_pg = ProcessGroup()

_ResizableSemaphore = ResizableSemaphore  # moved to download_common

_download_semaphore: _ResizableSemaphore | None = None
_semaphore_limit: int = 0

# ---------------------------------------------------------------------------
# yt-dlp management
# ---------------------------------------------------------------------------


def _ytdlp_bin() -> str | None:
    """Return path to yt-dlp binary: data-volume location first, then PATH fallback."""
    return resolve_binary(_YTDLP_BIN, "yt-dlp")


def get_ytdlp_info() -> dict:
    """Return {"installed": bool, "version": str | None, "path": str | None}."""
    path = _ytdlp_bin()
    if path is None:
        return {"installed": False, "version": None, "path": None}
    return {"installed": True, "version": probe_version(path), "path": path}


_YTDLP_BIN = os.path.join(DATA_DIR, "yt-dlp")  # stored in data volume, writable by container user
_YTDLP_URLS = {
    "stable": "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux",
    "nightly": "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/yt-dlp_linux",
}


def install_ytdlp(channel: str = "stable") -> None:
    """Download latest yt-dlp standalone binary from GitHub releases.

    The binary bundles all dependencies including curl-cffi.
    Blocking — callers must wrap in asyncio.to_thread if called from async context.
    """
    url = _YTDLP_URLS.get(channel, _YTDLP_URLS["stable"])
    install_binary(url, _YTDLP_BIN)


# ---------------------------------------------------------------------------
# Command builder
# ---------------------------------------------------------------------------


def referer_value(referer: str | None, url: str) -> str | None:
    """The Referer header an options value stands for, or None for no header.

    "auto" = this download's own URL, "origin" = its scheme://host/, anything
    else is sent literally.
    """
    referer = (referer or "").strip()
    if not referer:
        return None
    if referer.lower() == "auto":
        return url
    if referer.lower() == "origin":
        parts = urlsplit(url)
        return f"{parts.scheme}://{parts.netloc}/"
    return referer


def build_ytdlp_cmd(url: str, output_dir: str, options: dict) -> list[str]:
    """Build yt-dlp command list from options dict.

    options keys (all optional):
      audio_only: bool
      quality: "best"|"2160"|"1440"|"1080"|"720"|"480"|"360"
      codec: "auto"|"h264"|"hevc"|"av1"|"vp9" (video) or audio container for audio_only
      trim_start: "00:01:30"
      trim_end: "00:05:00"
      download_subs: bool
      sub_langs: "en,fr"
      extra_args: str
      impersonate: str
      concurrent_fragments: int — parallel fragment downloads per file (1-64, default 4)
      group_by_uploader: bool — nest each file in an %(uploader)s/ subfolder
      embed_metadata / embed_chapters: bool — write the tags / chapter markers into the
                     file (both default True, also when the key is missing)
      referer: str — Referer header; "auto" = this download's own URL, "origin" = its
                     scheme://host/, anything else = sent literally
      throttled_rate: str — re-extract a fresh connection if speed drops below this (e.g. "100K")
      cookies_file: str — path to temp cookies file (caller manages lifecycle)
    """
    audio_only: bool = bool(options.get("audio_only", False))
    quality: str = options.get("quality", "best") or "best"
    codec: str = options.get("codec", "auto") or "auto"
    trim_start: str | None = options.get("trim_start") or None
    trim_end: str | None = options.get("trim_end") or None
    download_subs: bool = bool(options.get("download_subs", False))
    sub_langs: str = options.get("sub_langs") or "en"
    extra_args_str: str = options.get("extra_args") or ""
    impersonate: str | None = options.get("impersonate") or None
    referer: str = (options.get("referer") or "").strip()
    throttled_rate: str = (options.get("throttled_rate") or "").strip()
    cookies_file: str | None = options.get("cookies_file") or None
    try:
        frags = int(options.get("concurrent_fragments") or 4)
    except (TypeError, ValueError):
        frags = 4
    frags = max(1, min(frags, 64))

    cmd: list[str] = [_ytdlp_bin() or "yt-dlp"]

    # Always-on flags
    cmd += ["--progress", "--newline", "--concurrent-fragments", str(frags)]
    # Embed upload date / title / description as container tags so downstream tools
    # (e.g. Identify's custom-show mode) can sort by real upload date, and chapters so
    # players get chapter markers. Both are on unless the row says otherwise; a row
    # saved before the options existed has no key and keeps embedding.
    if options.get("embed_metadata", True):
        cmd.append("--embed-metadata")
    if options.get("embed_chapters", True):
        cmd.append("--embed-chapters")

    # Output template. The filename is always `%(title)s` so yt-dlp sanitises it
    # (`/` → ⧸, `\` → ⧹, control chars stripped) — a raw title with a slash must
    # never reach `-o` as a literal or yt-dlp splits it into a folder. Collision
    # avoidance appends only a ` (N)` counter via `_output_title_suffix`.
    # group_by_uploader nests each file under an %(uploader)s/ dir — templated dir
    # part; yt-dlp expands the dir per video. Unknown uploader (non-YouTube
    # sources) falls back to an "Unknown" folder.
    title_suffix = options.get("_output_title_suffix") or ""
    uploader_dir = "%(uploader,channel,Unknown)s/" if options.get("group_by_uploader") else ""
    cmd += ["-o", f"{output_dir}/{uploader_dir}%(title)s{title_suffix}.%(ext)s"]

    # Format / quality selection
    if audio_only:
        # codec field reused as audio container when audio_only=True
        audio_fmt = codec if codec in _AUDIO_CONTAINERS else "mp3"
        cmd += ["-x", "--audio-format", audio_fmt]
    else:
        fmt, container = _format_selector(quality, codec)
        cmd += ["-f", fmt, "--merge-output-format", container]
        # Caps the *short* side (so a 1080p portrait video is 1080x1920), not the height.
        if sort := _format_sort(quality):
            cmd += ["-S", sort]

    # Trim / sections
    if trim_start or trim_end:
        start = trim_start or "0"
        end = trim_end or "inf"
        cmd += ["--download-sections", f"*{start}-{end}"]

    # Subtitles
    if download_subs:
        cmd += ["--write-subs", "--write-auto-subs", "--sub-langs", sub_langs]

    # Cookies
    if cookies_file and os.path.isfile(cookies_file):
        cmd += ["--cookies", cookies_file]

    # Impersonation
    if impersonate:
        cmd += ["--impersonate", impersonate]

    # Anti-throttle knobs (all no-ops when blank)
    if referer_header := referer_value(referer, url):
        cmd += ["--referer", referer_header]
    if throttled_rate:
        cmd += ["--throttled-rate", throttled_rate]

    # Extra user-supplied arguments
    if extra_args_str.strip():
        try:
            cmd += shlex.split(extra_args_str)
        except ValueError:
            cmd.append(extra_args_str)

    cmd.append(url)
    return cmd


def list_impersonate_targets() -> list[str]:
    """Return available impersonate target names from the installed yt-dlp binary.

    Blocking — callers must wrap in asyncio.to_thread if called from async context.
    """
    bin_path = _ytdlp_bin()
    if not bin_path:
        return []
    try:
        result = subprocess.run(
            [bin_path, "--list-impersonate-targets"],
            capture_output=True,
            text=True,
            timeout=15,
        )
        return parse_impersonate_targets(result.stdout)
    except Exception:
        return []


def _safe_dirname(name: str) -> str:
    """Sanitize a string for use as a filesystem directory name."""
    import unicodedata

    name = unicodedata.normalize("NFC", name)
    for ch in r'\/:*?"<>|':
        name = name.replace(ch, "_")
    name = name.strip(". ")
    return name[:100] or "playlist"


def unique_playlist_dir(output_dir: str, title: str) -> str:
    """Return a non-colliding playlist directory path under output_dir for *title*.

    Sites that don't expose a playlist title (flat-playlist dump has no
    "title"/"uploader") all fall back to the same generic "playlist" name via
    _safe_dirname — without this, two unrelated playlists would land in and
    mix files in the same folder.
    """
    safe = _safe_dirname(title)
    candidate = os.path.join(output_dir, safe)
    if not os.path.exists(candidate):
        return candidate
    n = 2
    while True:
        numbered = os.path.join(output_dir, f"{safe} ({n})")
        if not os.path.exists(numbered):
            return numbered
        n += 1


def fetch_playlist_info(url: str) -> dict | None:
    """Probe *url* to determine if it's a playlist.

    Returns a dict with keys:
      playlist_id: str
      playlist_title: str
      entries: list[{"url": str, "title": str | None, "index": int}]

    Returns None if the URL is not a playlist, or on any error.
    Blocking — wrap in asyncio.to_thread.
    """
    bin_path = _ytdlp_bin()
    if not bin_path:
        return None
    try:
        result = subprocess.run(
            [bin_path, "--dump-single-json", "--flat-playlist", "--no-warnings", url],
            capture_output=True,
            text=True,
            timeout=60,
        )
    except subprocess.TimeoutExpired:
        return None
    except Exception:
        return None

    if result.returncode != 0 or not result.stdout.strip():
        return None

    try:
        data = json.loads(result.stdout.strip())
    except json.JSONDecodeError:
        return None

    if data.get("_type") != "playlist":
        return None

    entries_raw = data.get("entries") or []
    entries = []
    for i, entry in enumerate(entries_raw):
        if not entry:
            continue
        video_url = entry.get("url") or entry.get("webpage_url")
        if not video_url:
            continue
        entries.append(
            {
                "url": video_url,
                "title": entry.get("title"),
                "index": i + 1,
            }
        )

    if not entries:
        return None

    return {
        "playlist_id": data.get("id") or data.get("webpage_url") or url,
        "playlist_title": data.get("title") or data.get("uploader") or "playlist",
        "entries": entries,
    }


# ---------------------------------------------------------------------------
# Semaphore helper
# ---------------------------------------------------------------------------


def get_semaphore(max_concurrent: int) -> _ResizableSemaphore:
    """Return the module-level download semaphore, creating it on first call.

    If called with a different limit than currently active, resizes it live.
    """
    global _download_semaphore, _semaphore_limit
    if _download_semaphore is None:
        _download_semaphore = _ResizableSemaphore(max_concurrent)
        _semaphore_limit = max_concurrent
    elif max_concurrent != _semaphore_limit:
        _download_semaphore.resize(max_concurrent)
        _semaphore_limit = max_concurrent
    return _download_semaphore


def set_max_concurrent(max_concurrent: int) -> None:
    """Apply a new concurrency limit immediately, even with no download in flight."""
    get_semaphore(max_concurrent)


# ---------------------------------------------------------------------------
# Progress parsing helpers
# ---------------------------------------------------------------------------

_PROGRESS_RE = re.compile(r"\[download\]\s+([\d.]+)%.*?at\s+(\S+)\s+ETA\s+(\S+)")
_DESTINATION_RE = re.compile(
    r"\[(?:download|ExtractAudio|ffmpeg|Merger|MoveFiles)\] Destination: (.+)$"
)
_MERGER_RE = re.compile(r'Merging formats into "(.+)"')
_FFMPEG_TIME_RE = re.compile(r"\btime=(\d+:\d+:\d+\.\d+)")


def _parse_progress(line: str) -> tuple[float, str, str] | None:
    """Return (pct, speed, eta) if line is a yt-dlp progress line, else None."""
    m = _PROGRESS_RE.search(line)
    if m:
        return float(m.group(1)), m.group(2), m.group(3)
    return None


def _log_output(download_id: int, line: str) -> None:
    """Send one non-progress yt-dlp output line to the server log.

    Downloads are not queue jobs and keep output only for a failed row, so this
    is the one place a warning on a successful run (e.g. a skipped fragment) is
    visible. WARNING/ERROR lines log at that level, the rest at INFO.
    """
    level = logging.WARNING if line.startswith(("WARNING", "ERROR")) else logging.INFO
    logger.log(level, "yt-dlp download %s: %s", download_id, line)


# Error text that marks a permanent failure: retrying cannot help.
_NO_RETRY_PATTERNS = (
    "video unavailable",
    "private video",
    "has been removed",
    "not found",
    "does not exist",
    "no such file",
    "unable to extract",
    "unsupported url",
)


def _is_permanent_failure(lines: list[str]) -> bool:
    """True when an ERROR line of yt-dlp's output names a permanent failure.

    Only ERROR lines are read: yt-dlp's warnings (for example "ffmpeg not found")
    share the output but say nothing about whether a transient failure is worth
    retrying.
    """
    errors = " ".join(line.lower() for line in lines if line.lstrip().startswith("ERROR"))
    return any(pattern in errors for pattern in _NO_RETRY_PATTERNS)


def _hhmmss_to_seconds(ts: str) -> float:
    """Convert HH:MM:SS.ss or MM:SS or raw seconds string to float seconds."""
    try:
        parts = ts.split(":")
        if len(parts) == 3:
            return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
        if len(parts) == 2:
            return int(parts[0]) * 60 + float(parts[1])
        return float(ts)
    except (ValueError, IndexError):
        return 0.0


def _parse_output_path(line: str) -> str | None:
    """Return output file path from destination/merger lines, else None."""
    m = _DESTINATION_RE.search(line)
    if m:
        return m.group(1).strip()
    m = _MERGER_RE.search(line)
    if m:
        return m.group(1).strip()
    return None


# ---------------------------------------------------------------------------
# Collision-free output title
# ---------------------------------------------------------------------------


def sanitize_collision_name(s: str) -> str:
    """Normalize a name the same way yt-dlp writes it to disk, for collision checks.

    Match what yt-dlp actually writes (`/` → U+29F8 ⧸, `\\` → U+29F9 ⧹) so the
    collision check sees the same names it produced.
    """
    import unicodedata

    return unicodedata.normalize("NFC", s).replace("/", "⧸").replace("\\", "⧹").strip()


def resolve_collision_suffix(existing_names: set[str], title: str) -> str:
    """Return a ` (N)` suffix such that *title* + suffix doesn't collide with
    any name in *existing_names* (already `sanitize_collision_name`d).

    The suffix is appended to a `%(title)s` output template as a *literal*, so it
    must never contain path separators — hence a counter rather than the whole
    (sanitised) title. yt-dlp itself sanitises `%(title)s`, which is why the title
    is left to the template and only the counter is injected here.
    """

    def _collides(candidate: str) -> bool:
        sc = sanitize_collision_name(candidate)
        return any(n.startswith(sc + ".") or n.startswith(sc + " [") for n in existing_names)

    if not _collides(title):
        return ""
    n = 1
    while _collides(f"{title} ({n})"):
        n += 1
    return f" ({n})"


def _collision_suffix(output_dir: str, title: str | None) -> str:
    """Return a ` (N)` suffix if a file with this title already exists, else "".

    Fallback path used only when the caller hasn't already resolved the suffix
    at enqueue time (see `resolve_collision_suffix` / api/downloads.py) — reads
    the directory fresh, so it's still subject to a TOCTOU race if two downloads
    sharing this output_dir and title are dispatched concurrently.
    """
    if not title or not output_dir or not os.path.isdir(output_dir):
        return ""
    try:
        existing = os.listdir(output_dir)
    except OSError:
        return ""
    names = {
        sanitize_collision_name(f)
        for f in existing
        if not f.endswith(".part") and not f.endswith(".ytdl")
    }
    return resolve_collision_suffix(names, title)


# Names claimed by downloads running right now, per folder. A download that has only
# just started has written nothing to disk, so the directory listing alone cannot see
# it: two simultaneous downloads titled "index" (every .m3u8) both chose `index.mp4` and
# overwrote each other's `.part-Frag*` files.
_reserved_lock = threading.Lock()
_reserved_names: dict[str, set[str]] = {}


def _reserve_collision_suffix(output_dir: str, title: str | None) -> tuple[str, Callable[[], None]]:
    """Like `_collision_suffix`, but also avoids names other running downloads hold,
    and claims the chosen name. Returns (suffix, release); call release when done."""
    if not title or not output_dir:
        return "", lambda: None
    key = os.path.abspath(output_dir)
    with _reserved_lock:
        reserved = _reserved_names.setdefault(key, set())
        on_disk: set[str] = set()
        if os.path.isdir(output_dir):
            try:
                on_disk = {
                    sanitize_collision_name(f)
                    for f in os.listdir(output_dir)
                    if not f.endswith(".part") and not f.endswith(".ytdl")
                }
            except OSError:
                pass
        suffix = resolve_collision_suffix(on_disk | {r + "." for r in reserved}, title)
        claimed = sanitize_collision_name(f"{title}{suffix}")
        reserved.add(claimed)

    def release() -> None:
        with _reserved_lock:
            names = _reserved_names.get(key)
            if names is not None:
                names.discard(claimed)
                if not names:
                    _reserved_names.pop(key, None)

    return suffix, release


# ---------------------------------------------------------------------------
# Part-file cleanup
# ---------------------------------------------------------------------------


USED_SUFFIX_KEY = "_used_title_suffix"
_FRAG_PART = re.compile(r"\.part-Frag\d+$")


def output_stem(download: Download) -> str | None:
    """The title plus the ` (N)` suffix this download's files carry on disk."""
    if not download.title:
        return None
    try:
        opts = json.loads(download.options or "{}")
    except ValueError:
        opts = {}
    return download.title + (opts.get("_output_title_suffix") or opts.get(USED_SUFFIX_KEY) or "")


def retry_options(options_json: str | None) -> str | None:
    """A retry's options: the name the old run resolved is dropped, so the retry picks a
    fresh one (and reserves it) instead of reusing a stale suffix."""
    try:
        opts = json.loads(options_json or "{}")
    except ValueError:
        return options_json
    if USED_SUFFIX_KEY not in opts:
        return options_json
    opts.pop(USED_SUFFIX_KEY)
    return json.dumps(opts)


def _cleanup_part_files(output_dir: str, title: str | None = None) -> None:
    """Delete yt-dlp temp files (.part, .ytdl, .part-FragN) belonging to this download.
    Pass `output_stem(download)` so a ` (N)` download leaves its same-titled siblings alone."""
    import unicodedata

    if not output_dir or not os.path.isdir(output_dir):
        return
    prefix = (
        unicodedata.normalize("NFC", title).replace("/", "_").replace("\x00", "").strip()
        if title
        else None
    )
    try:
        for fname in os.listdir(output_dir):
            if not (fname.endswith((".part", ".ytdl")) or _FRAG_PART.search(fname)):
                continue
            if prefix:
                name = unicodedata.normalize("NFC", fname)
                rest = name[len(prefix) :]
                if not name.startswith(prefix) or not (
                    rest.startswith(".") or rest.startswith(" [")
                ):
                    continue
            try:
                os.remove(os.path.join(output_dir, fname))
            except OSError:
                pass
    except OSError:
        pass


# ---------------------------------------------------------------------------
# Blocking download worker (runs in thread)
# ---------------------------------------------------------------------------


@dataclass
class PreparedStream:
    """What yt-dlp is pointed at for one download."""

    url: str
    server: UnmaskServer | None = None  # running loopback server; the caller stops it


def prepare_stream(
    download_id: int,
    url: str,
    options: dict,
    make_server: Callable[[str, dict[str, str]], UnmaskServer] = UnmaskServer,
) -> PreparedStream:
    """Apply the segment fix to a download's URL, when the user asked for it.

    ``unmask_segments`` serves the playlist through a loopback server that cuts the
    junk bytes some sites put in front of each segment, and points yt-dlp at that
    server. It starts a server the caller must stop. An address that is not a
    playlist (.m3u8) is left alone. The option is never switched on for the user.

    Changes ``options`` in place: yt-dlp talks to the local server, so the Referer
    the site needs moves to the server's own requests and is cleared for yt-dlp.
    """
    if not options.get("unmask_segments"):
        return PreparedStream(url)
    if ".m3u8" not in urlsplit(url).path.lower():
        logger.info(
            "download %s: the segment fix needs a playlist (.m3u8) address; ignored", download_id
        )
        return PreparedStream(url)
    headers = {}
    if referer := referer_value(options.get("referer"), url):
        headers["Referer"] = referer
    server = make_server(url, headers)
    options["referer"] = ""
    return PreparedStream(server.start(), server)


def _run_download_sync(download_id: int) -> None:
    """Blocking download worker. Intended to be called via asyncio.to_thread."""
    download: Download | None = None
    cookies_tmp: str | None = None
    unmask_server: UnmaskServer | None = None
    release_names: list[Callable[[], None]] = []
    db = SessionLocal()
    try:
        download = db.get(Download, download_id)
        if download is None:
            return

        # Mark running
        download.status = DownloadStatus.RUNNING
        download.started_at = now()
        db.commit()

        # Build command — write cookies to temp file if provided
        options = json.loads(download.options or "{}")

        raw_cookies: str = options.pop("cookies", "") or ""
        cookies_tmp = cookies_to_tempfile(raw_cookies)
        if cookies_tmp:
            options["cookies_file"] = cookies_tmp

        # Segment fix (opt-in): serve the playlist through the loopback server that
        # strips junk bytes off segments. The row keeps the address the user pasted;
        # only this run uses the local one.
        prepared = prepare_stream(download_id, download.url, options)
        unmask_server = prepared.server
        stream_url = prepared.url

        # Prefetch metadata (best-effort — don't fail if this errors)
        try:
            meta_cmd = [_ytdlp_bin() or "yt-dlp", "--dump-json", "--no-playlist"]
            if cookies_tmp and os.path.isfile(cookies_tmp):
                meta_cmd += ["--cookies", cookies_tmp]
            meta_cmd.append(stream_url)
            meta_result = subprocess.run(meta_cmd, capture_output=True, text=True, timeout=30)
            if meta_result.returncode == 0 and meta_result.stdout.strip():
                meta = json.loads(meta_result.stdout.strip().splitlines()[0])
                download.title = meta.get("title") or meta.get("fulltitle")
                download.uploader = meta.get("uploader") or meta.get("channel")
                download.thumbnail_url = meta.get("thumbnail")
                download.duration = meta.get("duration")
                db.commit()
        except Exception:
            pass  # metadata prefetch failure is non-fatal

        # Compute trim duration for ffmpeg progress estimation (trim_end - trim_start in seconds)
        trim_duration_s: float | None = None
        try:
            ts = options.get("trim_start") or "0"
            te = options.get("trim_end")
            if te and te != "inf":
                trim_duration_s = _hhmmss_to_seconds(te) - _hhmmss_to_seconds(ts)
                if trim_duration_s <= 0:
                    trim_duration_s = None
        except Exception:
            pass
        # Inject a ` (N)` suffix so a duplicate-URL re-download doesn't overwrite;
        # the title itself stays `%(title)s` in the template (yt-dlp sanitises it).
        # Playlist entries resolve this at enqueue time (api/downloads.py), sequentially,
        # so concurrent workers can't race each other onto the same output filename —
        # only recompute here when that wasn't already done (single-URL enqueues, whose
        # title isn't known until the metadata prefetch above just ran).
        if "_output_title_suffix" in options:
            suffix = options["_output_title_suffix"]
        else:
            suffix, release_name = _reserve_collision_suffix(download.output_dir, download.title)
            release_names.append(release_name)
            if suffix:
                options["_output_title_suffix"] = suffix
                # Remember the name this run used so cleanup (cancel, fail, delete)
                # targets its own files and not another download's with the same title.
                # A separate key: Retry strips it, so a retry resolves a fresh name.
                row_options = json.loads(download.options or "{}")
                row_options[USED_SUFFIX_KEY] = suffix
                download.options = json.dumps(row_options)
                db.commit()
        try:
            cmd = build_ytdlp_cmd(stream_url, download.output_dir, options)
        except Exception as exc:
            download.status = DownloadStatus.FAILED
            download.error = f"Failed to build yt-dlp command: {exc}"
            download.finished_at = now()
            db.commit()
            return

        # Bail out early if cancel was requested before subprocess started
        if _pg.is_cancel_requested(download_id):
            _pg.discard(download_id)
            download.status = DownloadStatus.CANCELLED
            download.finished_at = now()
            db.commit()
            return

        _MAX_ATTEMPTS = 3
        _RETRY_DELAYS = [5, 15, 30]  # seconds between attempts

        ytdlp_version = get_ytdlp_info().get("version") or "unknown"
        last_error: str = ""
        succeeded = False
        output_path: str | None = None

        for attempt in range(_MAX_ATTEMPTS):
            if _pg.is_cancel_requested(download_id):
                break

            if attempt > 0:
                delay = _RETRY_DELAYS[attempt - 1]
                attempt_str = f"Attempt {attempt}/{_MAX_ATTEMPTS - 1}"
                download.error = f"{attempt_str} failed, retrying in {delay}s…\n\n{last_error}"
                db.commit()
                time.sleep(delay)
                if _pg.is_cancel_requested(download_id):
                    break
                download.progress = 0.0
                download.speed = None
                download.eta = None
                db.commit()

            # Start subprocess
            try:
                proc = subprocess.Popen(
                    cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    start_new_session=True,
                )
            except FileNotFoundError:
                download.status = DownloadStatus.FAILED
                download.error = "yt-dlp not found. Go to Settings → Downloads and click Install."
                download.finished_at = now()
                db.commit()
                return

            _pg.register(download_id, proc)

            last_pct: float = -1.0
            output_lines: list[str] = []
            stalled = False

            try:
                if proc.stdout is None:
                    raise RuntimeError("subprocess stdout is None")

                last_output_time = time.time()
                while True:
                    ready, _, _ = select.select([proc.stdout], [], [], 5.0)
                    if not ready:
                        if time.time() - last_output_time > _STALL_TIMEOUT:
                            stalled = True
                            msg = (
                                f"[parallax] no output for {_STALL_TIMEOUT}s — "
                                "killing stalled process"
                            )
                            output_lines.append(msg)
                            try:
                                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
                            except (ProcessLookupError, OSError):
                                proc.kill()
                            break
                        continue

                    line = proc.stdout.readline()
                    if line == "":
                        break  # EOF — process closed stdout
                    last_output_time = time.time()
                    line = line.rstrip("\n")
                    output_lines.append(line)

                    detected_path = _parse_output_path(line)
                    if detected_path:
                        output_path = detected_path
                        last_pct = -1.0  # new stream (video/audio/merge) — percent resets to 0

                    parsed = _parse_progress(line)
                    if not parsed and line.strip() and not _FFMPEG_TIME_RE.search(line):
                        _log_output(download_id, line)
                    if parsed:
                        pct, speed, eta = parsed
                        if pct - last_pct >= 1.0:
                            download.progress = pct
                            download.speed = speed
                            download.eta = eta
                            db.commit()
                            last_pct = pct
                    elif trim_duration_s:
                        m = _FFMPEG_TIME_RE.search(line)
                        if m:
                            elapsed = _hhmmss_to_seconds(m.group(1))
                            if elapsed > 0:
                                pct = min(elapsed / trim_duration_s * 100.0, 99.0)
                                if pct - last_pct >= 1.0:
                                    download.progress = pct
                                    db.commit()
                                    last_pct = pct

                try:
                    proc.wait(timeout=15)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(timeout=5)

            finally:
                _pg.unregister(download_id)

            _pg.clear_cancel_requested(download_id)

            if proc.returncode == 0 and not stalled:
                succeeded = True
                break

            if _pg.is_cancelled(download_id) or _pg.is_cancel_requested(download_id):
                break

            tail = "\n".join(line for line in output_lines[-20:] if line.strip())
            last_error = f"[yt-dlp {ytdlp_version}] exited with code {proc.returncode}\n\n{tail}"

            # Don't retry permanent errors. Only ERROR lines count: yt-dlp's warnings
            # (for example "ffmpeg not found") also reach the tail and say nothing about
            # whether a transient failure is worth retrying.
            if _is_permanent_failure(output_lines[-20:]):
                break

        # Determine final status
        if succeeded:
            download.status = DownloadStatus.COMPLETED
            download.progress = 100.0
            download.finished_at = now()
            if output_path:
                download.output_path = output_path
        elif _pg.is_cancelled(download_id) or _pg.is_cancel_requested(download_id):
            _pg.discard(download_id)
            download.status = DownloadStatus.CANCELLED
            download.finished_at = now()
            _cleanup_part_files(download.output_dir, output_stem(download))
        else:
            download.status = DownloadStatus.FAILED
            download.error = last_error
            download.finished_at = now()
            _cleanup_part_files(download.output_dir, output_stem(download))

        db.commit()

    except Exception as exc:
        if download is not None:
            try:
                download.status = DownloadStatus.FAILED
                download.error = str(exc)
                download.finished_at = now()
                db.commit()
            except Exception:
                pass
    finally:
        db.close()
        for release_name in release_names:
            release_name()
        if unmask_server is not None:
            try:
                unmask_server.stop()
            except Exception:  # noqa: BLE001 - never let cleanup mask the download's own result
                logger.exception("download %s: could not stop the segment server", download_id)
        if cookies_tmp and os.path.exists(cookies_tmp):
            try:
                os.remove(cookies_tmp)
            except OSError:
                pass


# ---------------------------------------------------------------------------
# Async entry point
# ---------------------------------------------------------------------------


async def run_download(download_id: int, max_concurrent: int = 2) -> None:
    """Main download coroutine. Acquire semaphore then run blocking worker in thread."""
    sem = get_semaphore(max_concurrent)
    async with sem:
        await asyncio.to_thread(_run_download_sync, download_id)


# ---------------------------------------------------------------------------
# Cancellation
# ---------------------------------------------------------------------------


def cancel_download(download_id: int) -> bool:
    """Signal cancellation and kill active subprocess + its entire process group."""
    _pg.request_cancel(download_id)
    return _pg.cancel(download_id, sig=signal.SIGKILL)
