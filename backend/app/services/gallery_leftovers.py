"""Remove the unfinished files a gallery run through the ytdl backend leaves behind.

yt-dlp reports every video it is about to write (its target path and format ids) into a
report file. When the run ends, however it ends, only files that carry one of those names,
have the shape of an unfinished file and were not there before the run are removed.
"""

import json
import logging
import os
import re
import tempfile
import threading
import unicodedata
from collections.abc import Iterator
from contextlib import contextmanager

logger = logging.getLogger(__name__)

# Report files of the runs in progress: a video another run is writing is not ours to remove.
_lock = threading.Lock()
_live_reports: set[str] = set()

# What a partly written download is called: `.part`, `.part-FragN[.part]`, `.ytdl`.
_PARTIAL = r"(?:\.part(?:-Frag\d+(?:\.part)?)?|\.ytdl)"
# `<name>.<ext>` files that are not the finished video (a thumbnail shares its name).
_NOT_MEDIA = {"part", "ytdl", "jpg", "jpeg", "png", "webp", "gif"}


def report_options(report: str) -> dict:
    """yt-dlp options that make it append each video's target to *report* before writing it."""
    # The report path is itself read as an output template, hence the doubled `%`.
    target = ["%(.{filename,format_id})j", report.replace("%", "%%")]
    return {"print_to_file": {"before_dl": [target]}}


@contextmanager
def leftover_sweep(base_dir: str) -> Iterator[str]:
    """Wrap one run into *base_dir*; yields the report file to pass to `report_options`."""
    fd, report = tempfile.mkstemp(prefix="parallax_targets_", suffix=".jsonl")
    os.close(fd)
    before, unread = _files_under(base_dir)
    with _lock:
        _live_reports.add(report)
    try:
        yield report
    finally:
        with _lock:
            _live_reports.discard(report)
            try:
                _sweep(report, base_dir, before, unread)
            except OSError as exc:
                logger.warning("gallery leftovers in %s not removed: %s", base_dir, exc)
            try:
                os.remove(report)
            except OSError:
                pass


def _files_under(base_dir: str) -> tuple[dict[str, set[str]], list[str]]:
    """(real directory -> file names, directories that could not be listed), following
    symlinked folders (each directory once)."""
    found: dict[str, set[str]] = {}
    unread: list[str] = []

    def failed(exc: OSError) -> None:
        if not isinstance(exc, FileNotFoundError):  # a missing folder held nothing
            unread.append(os.path.realpath(exc.filename))

    for dirpath, dirs, names in os.walk(base_dir, onerror=failed, followlinks=True):
        real = os.path.realpath(dirpath)
        if real in found:
            dirs.clear()
            continue
        found[real] = set(names)
    return found, unread


def _targets(report: str, base_dir: str) -> dict[tuple[str, str], set[str]]:
    """(directory, name without extension) -> format ids, for targets inside *base_dir*."""
    base = os.path.abspath(base_dir)
    targets: dict[tuple[str, str], set[str]] = {}
    try:
        with open(report, encoding="utf-8", errors="replace") as f:
            lines = f.read().splitlines()
    except OSError:
        return targets
    for line in lines:
        try:
            entry = json.loads(line)
            path = os.path.abspath(entry["filename"])
            format_ids = entry["format_id"].split("+")
        except (ValueError, KeyError, TypeError, AttributeError):
            continue  # a line cut short by a kill, or not what we asked for
        if os.path.commonpath([base, path]) != base:
            continue
        stem = os.path.splitext(os.path.basename(path))[0]
        if stem:
            key = (os.path.realpath(os.path.dirname(path)), unicodedata.normalize("NFC", stem))
            targets.setdefault(key, set()).update(format_ids)
    return targets


def _leftovers(names: list[str], stem: str, format_ids: set[str]) -> list[str]:
    """The names among *names* that are unfinished files of the video called *stem*."""
    tails = {}
    for name in names:
        normal = unicodedata.normalize("NFC", name)
        if normal.startswith(stem + "."):
            tails[name] = normal[len(stem) :]
    # Separate streams exist only when several formats are merged into one file.
    ids = "|".join(map(re.escape, format_ids)) if len(format_ids) > 1 else None
    piece = rf"\.f(?:{ids})\.[A-Za-z0-9]+" if ids else r"(?!)"
    unfinished = re.compile(rf"(?:{piece}|\.[A-Za-z0-9]+){_PARTIAL}|\.temp\.[A-Za-z0-9]+")
    merged = any(
        re.fullmatch(r"\.[A-Za-z0-9]+", tail) and tail[1:].lower() not in _NOT_MEDIA
        for tail in tails.values()
    )
    return [
        name
        for name, tail in tails.items()
        if unfinished.fullmatch(tail) or (not merged and re.fullmatch(piece, tail))
    ]


def _sweep(report: str, base_dir: str, before: dict[str, set[str]], unread: list[str]) -> None:
    targets = _targets(report, base_dir)
    # Listed before the other reports are read: a run reports a video before writing it.
    listings = {d: os.listdir(d) for d, _ in targets if os.path.isdir(d)}
    claimed = {key for other in _live_reports for key in _targets(other, base_dir)}
    for (directory, stem), format_ids in targets.items():
        if (directory, stem) in claimed:
            continue
        if any(os.path.commonpath([u, directory]) == u for u in unread):
            continue
        existed = before.get(directory, set())
        for name in _leftovers(listings.get(directory, []), stem, format_ids):
            if name in existed:
                continue
            path = os.path.join(directory, name)
            try:
                os.remove(path)
                logger.info("removed unfinished download %s", path)
            except FileNotFoundError:
                pass
            except OSError as exc:
                logger.warning("unfinished download %s not removed: %s", path, exc)
