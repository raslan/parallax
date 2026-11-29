"""Adopt subtitles that live in `Subs/`-style folders into the season folder beside
their video, named for it.

Scene and web releases ship subtitles in a folder next to the episodes, named
`2_English.srt`, `English.srt` or a DVD-style `2_English.idx` + `.sub` pair. Identify
moves the episodes into `Season 01/`, so those files have to move with them or the
Subtitles page stops finding them.

Matching is deliberately conservative: a file is adopted only when its name names its
video (its stem is the video's or starts with it) or when the episode number in its
name resolves to exactly one video in the folder tree. Anything else is left where it
is and reported as unplaced, never guessed.
"""

import os
import re

from app.services.subtitle_files import _language_of
from app.services.subtitle_names import parse_tag, subtitle_path
from app.services.subtitle_service import SUBTITLE_EXTENSIONS

# The folder names a release uses for its subtitles (compared case-insensitively).
_SUBS_FOLDER_NAMES = {"subs", "subtitles", "sub"}

# Extension kept even though it is not a playable subtitle: it indexes a `.sub` pair,
# so leaving it behind would strand the pair.
_IDX_EXT = ".idx"

_ADOPTABLE_EXTS = SUBTITLE_EXTENSIONS | {_IDX_EXT}

# "2_English", "3-French", "04.Subtitle", "12 Subs" — a leading episode number.
_LEADING_EPISODE = re.compile(r"^\s*(\d{1,4})\s*[_\-. ]")

# Words a releaser uses to label a second subtitle of the same language.
_MARKER_WORDS = ("sdh", "cc", "forced", "commentary")

_UNKNOWN_LANG = "und"


def _stem(name: str) -> str:
    return os.path.splitext(os.path.basename(name))[0]


def _episode_of(name: str) -> int | None:
    """The episode number a subtitle's name implies, or None."""
    stem = _stem(name)
    if stem.isdigit() and len(stem) <= 4:
        return int(stem)
    m = _LEADING_EPISODE.match(stem)
    return int(m.group(1)) if m else None


def _marker_of(name: str) -> str | None:
    """A label token from a subtitle's name (`sdh`, `cc`, `forced`, `commentary`)."""
    words = {w.lower() for w in re.split(r"[\s._\-()\[\]]+", _stem(name)) if w}
    for word in _MARKER_WORDS:
        if word in words:
            return word
    return None


def _under(path: str, folder: str) -> bool:
    """True if `path` sits inside `folder` (or is in it)."""
    folder = folder.rstrip("/")
    return path == folder or path.startswith(folder + "/")


def _subs_folders_for(videos: list[dict], root: str) -> list[str]:
    """Every folder worth scanning for adoptable subtitles: a `Subs`-style folder
    (the root, a video's own folder, or one level above either), and each video's own
    folder — which catches a subtitle already sitting beside its video under a name
    only Identify's rename will tidy."""
    parents: set[str] = {os.path.abspath(root)}
    folders: list[str] = []
    for video in videos:
        folder = os.path.dirname(video["file_path"])
        if not folder:
            continue
        abs_folder = os.path.abspath(folder)
        if abs_folder not in folders:
            folders.append(abs_folder)
        parents.add(abs_folder)
        parents.add(os.path.dirname(abs_folder))

    found: list[str] = []
    for parent in sorted(parents):
        try:
            entries = os.listdir(parent)
        except (PermissionError, FileNotFoundError, NotADirectoryError):
            continue
        for entry in sorted(entries):
            if entry.lower() not in _SUBS_FOLDER_NAMES:
                continue
            candidate = os.path.join(parent, entry)
            # One level above a video's folder is only in scope for the source root
            # itself, so a sibling show's `Subs/` is never pulled in.
            if os.path.isdir(candidate) and (parent == os.path.abspath(root) or parent in folders):
                found.append(candidate)
    # A video's own folder last, so a same-name file in a Subs/ folder is matched first.
    return found + [f for f in folders if f not in found]


def _parse_name(sub_path: str, video_path: str) -> tuple[str, bool, str | None]:
    """(language, hearing_impaired, extra label) for a subtitle file.

    A file already named in the app's own format (`<video stem>.en.hi.srt`,
    `<video stem>.en.sdh.srt`) is read with `subtitle_names.parse_tag` so a re-run
    keeps its language and marker. Anything else (`2_English.srt`, `English.srt`)
    falls back to the loose-name reader, with the marker taken from the words in
    the name."""
    stem = _stem(sub_path)
    video_stem = _stem(video_path)
    if stem.startswith(video_stem + "."):
        tag = parse_tag(stem[len(video_stem) + 1 :])
        if tag.lang and tag.lang != _UNKNOWN_LANG:
            return tag.lang, tag.hearing_impaired, tag.label
    return (
        _language_of(os.path.basename(sub_path)) or _UNKNOWN_LANG,
        False,
        _marker_of(sub_path),
    )


class SubsIndex:
    """The subtitles found in `Subs`-style folders, already matched to a video."""

    def __init__(self, matches: list[tuple[str, dict]], unplaced: list[str]) -> None:
        self._matches = matches  # [(sub_path, video)]
        self._unplaced = unplaced

    def ops(self, final_path) -> tuple[list[dict], list[str]]:
        """Rename every matched subtitle to follow its video's final path.
        Returns `(rename_ops, unplaced_paths)`."""
        ops: list[dict] = []
        taken: dict[tuple[str, str, str], set[str]] = {}
        for sub_path, video in self._matches:
            video_final = final_path(video["file_path"])
            ext = os.path.splitext(sub_path)[1].lower()
            lang, hearing_impaired, marker = _parse_name(sub_path, video["file_path"])
            key = (video_final, lang, ext, hearing_impaired)
            markers_used = taken.setdefault(key, set())
            token = self._token_for(marker, markers_used)

            # Never let a move land on a file that is already there: `shutil.move`
            # would silently destroy it. An existing subtitle of the same language
            # keeps its name and the newcomer takes a numbered one.
            candidate = subtitle_path(
                video_final, lang, hearing_impaired=hearing_impaired, token=token, ext=ext
            )
            n = 2
            while os.path.abspath(candidate) != os.path.abspath(sub_path) and os.path.exists(
                candidate
            ):
                candidate = subtitle_path(
                    video_final,
                    lang,
                    hearing_impaired=hearing_impaired,
                    token=f"v{n}",
                    ext=ext,
                )
                n += 1

            markers_used.add(token or "")
            if os.path.abspath(sub_path) == os.path.abspath(candidate):
                continue
            ops.append({"old_path": sub_path, "new_path": candidate})
        return ops, list(self._unplaced)

    @staticmethod
    def _token_for(marker: str | None, used: set[str]) -> str | None:
        """The extra token that keeps a second subtitle of one language from
        overwriting the first: its own label, else a numbered variant."""
        if marker is not None and marker not in used:
            return marker
        if "" not in used:
            return None
        n = 2
        while f"v{n}" in used:
            n += 1
        return f"v{n}"


def build_subs_index(videos: list[dict], root: str) -> SubsIndex:
    """Find the subtitles in `Subs`-style folders and match each to one video.

    `videos` are `{"file_path", "season_number", "episode_number"}` dicts;
    `episode_number` is None for a movie.
    """
    matches: list[tuple[str, dict]] = []
    unplaced: list[str] = []
    seen: set[str] = set()

    for subs_dir in _subs_folders_for(videos, root):
        scope = [v for v in videos if _under(v["file_path"], os.path.dirname(subs_dir))]
        try:
            names = sorted(os.listdir(subs_dir))
        except (PermissionError, FileNotFoundError, NotADirectoryError):
            continue
        for name in names:
            path = os.path.join(subs_dir, name)
            if os.path.splitext(name)[1].lower() not in _ADOPTABLE_EXTS:
                continue
            if not os.path.isfile(path) or path in seen:
                continue
            seen.add(path)
            video = _match_one(path, scope)
            if video is None:
                unplaced.append(path)
            else:
                matches.append((path, video))

    return SubsIndex(matches, unplaced)


def _match_one(sub_path: str, scope: list[dict]) -> dict | None:
    """The one video `sub_path` belongs to, or None when it cannot be told."""
    stem = _stem(sub_path)

    # Already named for a video: "<video stem>.en.srt" beside or near it.
    named = [v for v in scope if stem == _stem(v["file_path"])]
    if not named:
        named = [v for v in scope if stem.startswith(_stem(v["file_path"]) + ".")]
    if len(named) == 1:
        return named[0]
    if len(named) > 1:
        return None

    # An episode number that resolves to exactly one video in scope.
    episode = _episode_of(sub_path)
    if episode is not None:
        at_episode = [v for v in scope if v.get("episode_number") == episode]
        return at_episode[0] if len(at_episode) == 1 else None

    # No episode number at all and only one video to belong to (a per-episode Subs/
    # folder, or a movie's own folder): the file is that video's.
    return scope[0] if len(scope) == 1 else None
