"""Remove the unfinished files a gallery run leaves behind.

Before writing a file, each downloader appends it to the run's report file: yt-dlp its target
path and format ids (a JSON object), gallery-dl the path it is about to download (a JSON
string, whose partial is that path plus `.part`). When the run ends, only files that carry one
of those names, have the shape of an unfinished file and were not there before the run are
removed.
"""

import json
import logging
import os
import re
import tempfile
import threading
import unicodedata
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field

logger = logging.getLogger(__name__)

# For each run in progress, its report file -> the files that are not its to remove because
# they were there before it. A file another run has reported is not removed either.
_lock = threading.Lock()
_live: dict[str, dict[str, set[str]]] = {}

# What a partly written download is called: `.part`, `.part-FragN[.part]`, `.ytdl`.
_PARTIAL = r"(?:\.part(?:-Frag\d+(?:\.part)?)?|\.ytdl)"
# `<name>.<ext>` files that are not the finished video (a thumbnail shares its name).
_NOT_MEDIA = {"part", "ytdl", "jpg", "jpeg", "png", "webp", "gif"}


def report_options(report: str) -> dict:
    """yt-dlp options that make it append each video's target to *report* before writing it."""
    # The report path is itself read as an output template, hence the doubled `%`.
    target = ["%(.{filename,format_id})j", report.replace("%", "%%")]
    return {"print_to_file": {"before_dl": [target]}}


def report_args(report: str) -> list[str]:
    """gallery-dl arguments for a run of its own extractors: report each file, and each video
    it hands to yt-dlp, to *report* before writing it."""
    # `temppath` stays empty until the file's own path is built, so an earlier file's name is
    # never reported in its place.
    args = [
        "-o",
        "path-metadata=_parallax_path",
        "--Print-to-file",
        "prepare-after:{_parallax_path.temppath!j}",
        report,
    ]
    # yt-dlp takes its options from the downloader for a handed-over file, and from its own
    # extractor (under either category) for a queued `ytdl:` link.
    ytdl = json.dumps(report_options(report))
    for section in ("downloader.ytdl", "extractor.ytdl", "extractor.ytdl-generic"):
        args += ["-o", f"{section}.raw-options={ytdl}"]
    return args


@contextmanager
def leftover_sweep(base_dir: str, wanted: Callable[[], bool] = lambda: True) -> Iterator[str]:
    """Wrap one run into *base_dir*; yields the report file to pass to `report_options` or
    `report_args`. *wanted* is asked when the run ends: False keeps its unfinished files."""
    fd, report = tempfile.mkstemp(prefix="parallax_targets_", suffix=".jsonl")
    os.close(fd)
    before, unread = _files_under(base_dir)
    with _lock:
        _live[report] = before
    try:
        yield report
    finally:
        with _lock:
            del _live[report]
            try:
                targets = _targets(report, base_dir)
                if wanted():
                    _sweep(targets, base_dir, before, unread)
                _hand_over(targets)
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


@dataclass
class _Target:
    format_ids: set[str] = field(default_factory=set)  # reported by yt-dlp
    files: set[str] = field(default_factory=set)  # names gallery-dl downloads itself


def _targets(report: str, base_dir: str) -> dict[tuple[str, str], _Target]:
    """(directory, name without extension) -> what was reported, for targets in *base_dir*."""
    base = os.path.abspath(base_dir)
    targets: dict[tuple[str, str], _Target] = {}
    try:
        with open(report, encoding="utf-8", errors="replace") as f:
            lines = f.read().splitlines()
    except OSError:
        return targets
    for line in lines:
        try:
            entry = json.loads(line)
            if isinstance(entry, str):
                filename, format_ids = entry, []
            else:
                filename, format_ids = entry["filename"], entry["format_id"].split("+")
            if not filename:
                continue  # gallery-dl does not know the name yet
            path = os.path.abspath(filename)
        except (ValueError, KeyError, TypeError, AttributeError):
            continue  # a line cut short by a kill, or not what we asked for
        if os.path.commonpath([base, path]) != base:
            continue
        name = unicodedata.normalize("NFC", os.path.basename(path))
        stem = os.path.splitext(name)[0]
        if stem:
            key = (os.path.realpath(os.path.dirname(path)), stem)
            target = targets.setdefault(key, _Target())
            if format_ids:
                target.format_ids.update(format_ids)
            else:
                target.files.add(name)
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


def _sweep(
    targets: dict[tuple[str, str], _Target],
    base_dir: str,
    before: dict[str, set[str]],
    unread: list[str],
) -> None:
    # Listed before the other reports are read: a run reports a file before writing it.
    # Once per folder, keyed by normalised name: a gallery can put thousands of files in one.
    listings = {
        d: {unicodedata.normalize("NFC", n): n for n in os.listdir(d)}
        for d in {d for d, _ in targets}
        if os.path.isdir(d)
    }
    claimed = {key for other in _live for key in _targets(other, base_dir)}
    for (directory, stem), target in targets.items():
        if (directory, stem) in claimed:
            continue
        if any(os.path.commonpath([u, directory]) == u for u in unread):
            continue
        existed = before.get(directory, set())
        names = listings.get(directory, {})
        found = {names[part] for f in target.files if (part := f"{f}.part") in names}
        if target.format_ids:
            found.update(_leftovers(list(names.values()), stem, target.format_ids))
        for name in found:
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


def _hand_over(targets: dict[tuple[str, str], _Target]) -> None:
    """What an ended run leaves behind is, to the runs still going, a file that was there
    before them: they may resume it, but it is not theirs to remove."""
    if not _live:
        return
    stems: dict[str, set[str]] = {}
    for directory, stem in targets:
        stems.setdefault(directory, set()).add(stem)
    for directory, wanted in stems.items():
        if not os.path.isdir(directory):
            continue
        left = set()
        for name in os.listdir(directory):
            normal = unicodedata.normalize("NFC", name)
            # `<stem>.<anything>`, trying each dot as the end of the stem
            if any(c == "." and normal[:i] in wanted for i, c in enumerate(normal)):
                left.add(name)
        for before in _live.values():
            before.setdefault(directory, set()).update(left)
