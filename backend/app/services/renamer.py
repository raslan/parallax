import os
import re
import shutil

from app.models.library_folder import LibraryFolder
from app.services.common import is_ignored_dir
from app.services.observatory_repath import follow_moves
from app.services.path_map import PathMap
from app.services.protected_folders import check_renamable
from app.services.scanner import VIDEO_EXTENSIONS
from app.services.subtitle_adopt import build_subs_index


def safe_name(s: str) -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", s)
    return cleaned.strip(". ")


def movie_file_name(title: str, year: int | None, ext: str) -> str:
    suffix = f" ({year})" if year else ""
    return f"{safe_name(title)}{suffix}{ext}"


def movie_folder_name(title: str, year: int | None) -> str:
    suffix = f" ({year})" if year else ""
    return f"{safe_name(title)}{suffix}"


def tv_folder_name(title: str, year: int | None) -> str:
    suffix = f" ({year})" if year else ""
    return f"{safe_name(title)}{suffix}"


def tv_file_name(
    show: str, year: int | None, season: int, episode: int, ep_title: str, ext: str
) -> str:
    suffix = f" ({year})" if year else ""
    return f"{safe_name(show)}{suffix} - S{season:02d}E{episode:02d} - {safe_name(ep_title)}{ext}"


def tv_season_folder_name(season: int) -> str:
    return f"Season {season:02d}"


def list_video_files(folder_path: str) -> list[str]:
    results = []
    try:
        for dirpath, dirs, filenames in os.walk(folder_path):
            # A backup in `_originals` has its video's own name: renamed, it would take its place.
            dirs[:] = [d for d in dirs if not is_ignored_dir(d)]
            for name in filenames:
                if os.path.splitext(name)[1].lower() in VIDEO_EXTENSIONS:
                    results.append(os.path.join(dirpath, name))
    except (PermissionError, FileNotFoundError, NotADirectoryError):
        return []
    return sorted(results, key=lambda p: p.lower())


def guess_media(folder_path: str, files: list[str]) -> dict:
    from guessit import guessit as _guessit

    folder_name = os.path.basename(os.path.normpath(folder_path))
    info = _guessit(folder_name)
    # If folder guess isn't marked as episode, check if files are episodes
    if files and info.get("type") != "episode":
        file_info = _guessit(os.path.basename(files[0]))
        if file_info.get("type") == "episode":
            # Files are episodes but folder name didn't indicate it; use file's type
            # but preserve folder's title if it exists (it's usually cleaner than filename)
            info = {**file_info, "title": info.get("title") or file_info.get("title")}
    # Fallback: if folder name was too generic to yield a title, try the first file
    if not info.get("title") and files:
        info = _guessit(os.path.basename(files[0]))

    return {
        "title": str(info.get("title", "")),
        "year": info.get("year"),
        "type": "tv" if info.get("type") == "episode" else "movie",
    }


def guess_file_episodes(files: list[str]) -> list[dict]:
    """Per-file season/episode guess — unlike guess_media, which only looks at
    the folder name once, this runs guessit on every individual filename so
    files can be auto-placed into the correct episode slot regardless of what
    order they were listed in or what season the folder itself suggests.
    A file guessit can't confidently parse gets season/episode both None, so
    the caller can fall back to leaving it for manual placement."""
    from guessit import guessit as _guessit

    results = []
    for fp in files:
        info = _guessit(os.path.basename(fp))
        season = info.get("season")
        episode = info.get("episode")
        # guessit returns a list for multi-episode releases (e.g. "S01E01E02")
        # instead of a plain int — take the first value rather than choking.
        if isinstance(season, list):
            season = season[0] if season else None
        if isinstance(episode, list):
            episode = episode[0] if episode else None
        results.append(
            {
                "file_path": fp,
                "season": season,
                "episode": episode,
            }
        )
    return results


class NameClash(Exception):
    """A rename would put one file over another. The message is user-facing."""


def _same_file(old: str, new: str) -> bool:
    """A change of letter case on a disk that ignores it. A link is not the file it points to."""
    if old.lower() != new.lower() or not (os.path.lexists(old) and os.path.lexists(new)):
        return False
    return os.path.samestat(os.lstat(old), os.lstat(new))


def plan_moves(file_ops: list[dict]) -> list[list[dict]]:
    """The renames in groups to run one after another, each free of the names the one before it
    left (E02 moves to E03 before E01 becomes E02). Raises NameClash when a file would land on
    another: `shutil.move` replaces it without a word."""
    sources: dict[str, str] = {}
    for op in file_ops:
        old, new = os.path.abspath(op["old_path"]), os.path.abspath(op["new_path"])
        if new in sources:
            names = f"“{os.path.basename(sources[new])}” and “{os.path.basename(old)}”"
            raise NameClash(f"{names} would both be named “{os.path.basename(new)}”")
        sources[new] = old

    left: set[str] = set()
    groups: list[list[dict]] = []
    waiting = list(file_ops)
    while waiting:
        ready, blocked = [], []
        for op in waiting:
            old, new = os.path.abspath(op["old_path"]), os.path.abspath(op["new_path"])
            free = new in left or not os.path.lexists(new) or _same_file(old, new)
            (ready if free else blocked).append(op)
        if not ready:
            old, new = blocked[0]["old_path"], blocked[0]["new_path"]
            raise NameClash(
                f"“{os.path.basename(new)}” is already there, so “{os.path.basename(old)}” "
                "cannot take its name. Nothing was renamed."
            )
        left |= {os.path.abspath(op["old_path"]) for op in ready}
        groups.append(ready)
        waiting = blocked
    return groups


def _unmatched_path(folder: str, path: str, taken: set[str]) -> str:
    """A name of its own in `Unmatched/`: files from different folders can share one."""
    stem, ext = os.path.splitext(os.path.basename(path))
    new, n = os.path.join(folder, "Unmatched", stem + ext), 2
    while new in taken or (os.path.lexists(new) and new != os.path.abspath(path)):
        new = os.path.join(folder, "Unmatched", f"{stem} ({n}){ext}")
        n += 1
    taken.add(new)
    return new


def compute_ops(
    folder_path: str,
    media_type: str,
    tmdb_data: dict,
    mappings: list[dict],
    target_dir: str | None = None,
) -> tuple[list[dict], list[dict], list[str]]:
    """
    Compute file and folder rename operations without touching the filesystem.

    tmdb_data: {"title": str, "year": int|None, "season_number": int|None}
    mappings: [{"file_path": str, "episode_number": int|None, "episode_name": str|None}]
    target_dir: optional destination the renamed folder is moved into; when None
        the folder is renamed in place under its current parent.

    Returns (file_ops, folder_ops, unplaced_subtitles). Each op:
    {"old_path": str, "new_path": str}. File ops must be applied before folder ops.
    `unplaced_subtitles` are subtitle files found next to the videos that could not
    be matched to one of them, so they are left where they are.
    """
    file_ops: list[dict] = []
    folder_ops: list[dict] = []
    title = tmdb_data["title"]
    year = tmdb_data.get("year")
    abs_folder = os.path.abspath(folder_path)
    dest_parent = os.path.abspath(target_dir) if target_dir else os.path.dirname(abs_folder)
    final_by_src: dict[str, str] = {}

    unmatched: set[str] = set()

    if media_type == "movie":
        # A trailer, sample or extra beside the picked film keeps its name and place.
        picked = [m for m in mappings if m.get("episode_number") is not None] or mappings
        final_by_src = {fp: fp for m in mappings if (fp := m.get("file_path", ""))}
        for m in picked:
            fp = m.get("file_path", "")
            if not fp:
                continue
            ext = os.path.splitext(fp)[1].lower()
            new_path = os.path.join(abs_folder, movie_file_name(title, year, ext))
            final_by_src[fp] = new_path
            if os.path.abspath(fp) != os.path.abspath(new_path):
                file_ops.append({"old_path": fp, "new_path": new_path})

        new_folder = os.path.join(dest_parent, movie_folder_name(title, year))
        if abs_folder != os.path.abspath(new_folder):
            folder_ops.append({"old_path": folder_path, "new_path": new_folder})

    else:
        for m in mappings:
            fp = m.get("file_path", "")
            ep_num = m.get("episode_number")
            ep_name = m.get("episode_name") or f"Episode {ep_num}"
            season = m.get("season_number")
            season = 1 if season is None else season
            if not fp:
                continue
            if ep_num is None:
                new_path = _unmatched_path(abs_folder, fp, unmatched)
                final_by_src[fp] = new_path
                if os.path.abspath(fp) != os.path.abspath(new_path):
                    file_ops.append({"old_path": fp, "new_path": new_path})
                continue
            ext = os.path.splitext(fp)[1].lower()
            season_dir = os.path.join(abs_folder, tv_season_folder_name(season))
            new_path = os.path.join(
                season_dir, tv_file_name(title, year, season, ep_num, ep_name, ext)
            )
            final_by_src[fp] = new_path
            if os.path.abspath(fp) != os.path.abspath(new_path):
                file_ops.append({"old_path": fp, "new_path": new_path})

        new_folder = os.path.join(dest_parent, tv_folder_name(title, year))
        if abs_folder != os.path.abspath(new_folder):
            folder_ops.append({"old_path": folder_path, "new_path": new_folder})

    # Subtitles are matched to their final video path in one pass, so a file in a
    # show-root Subs/ can still be told apart by its episode number.
    index = build_subs_index(
        [
            {
                "file_path": fp,
                "season_number": m.get("season_number"),
                "episode_number": m.get("episode_number"),
            }
            for m in mappings
            if (fp := m.get("file_path", ""))
        ],
        abs_folder,
    )
    sub_ops, unplaced = index.ops(
        lambda src: final_by_src.get(src, os.path.join(abs_folder, os.path.basename(src)))
    )
    file_ops.extend(sub_ops)

    return file_ops, folder_ops, unplaced


def apply_ops(
    file_ops: list[dict],
    folder_ops: list[dict],
    db,
    nfo_ops: list[dict] | None = None,
) -> tuple[list[str], list[dict]]:
    """
    Execute rename operations in order: files first, then folders, then any
    .nfo sidecar writes (paths already point at the post-move location).
    Updates every path stored in the DB, a backup's included.
    Returns (successes, failures). Raises ProtectedFolder or NameClash, with nothing moved, when
    an operation would move a folder that must stay where it is or put a file over another.
    """
    from app.services.folder_paths import repath_main  # which needs this module's `safe_name`

    # shutil.move takes a folder in file_ops too, so those are checked as well.
    for op in [*folder_ops, *(op for op in file_ops if os.path.isdir(op["old_path"]))]:
        check_renamable(db, op["old_path"])

    groups = plan_moves(file_ops)

    successes: list[str] = []
    failures: list[dict] = []

    for group in groups:
        moved: dict[str, str] = {}
        for op in group:
            old, new = op["old_path"], op["new_path"]
            try:
                if os.path.lexists(new) and not _same_file(old, new):
                    raise OSError(f"“{os.path.basename(new)}” is already there")
                os.makedirs(os.path.dirname(new), exist_ok=True)
                shutil.move(old, new)  # may sit on another mount
                moved[old] = new
            except (OSError, shutil.Error) as e:
                failures.append({"path": old, "error": str(e)})
        if moved:
            follow_moves(PathMap(files=moved))
            repath_main(db, PathMap(files=moved), first=True)
            db.commit()
            successes += moved

    for op in folder_ops:
        try:
            if os.path.exists(op["new_path"]):
                raise OSError(f"destination already exists: {op['new_path']}")
            if db.query(LibraryFolder).filter(LibraryFolder.path == op["new_path"]).first():
                raise OSError(
                    f"{op['new_path']} belongs to a library you removed but kept. "
                    "Delete it for good in Settings → Libraries first."
                )
            parent_dir = os.path.dirname(op["new_path"])
            os.makedirs(parent_dir, exist_ok=True)
            # shutil.move (not os.rename) so a target_dir on another filesystem
            # works — os.rename raises EXDEV across mount points.
            shutil.move(op["old_path"], op["new_path"])
            moves = PathMap(dirs={op["old_path"]: op["new_path"]})
            follow_moves(moves)  # reads where the library folders were, so before they change
            repath_main(db, moves, first=True)
            db.commit()
            successes.append(op["old_path"])
        except (OSError, shutil.Error) as e:
            failures.append({"path": op["old_path"], "error": str(e)})

    for op in nfo_ops or []:
        try:
            os.makedirs(os.path.dirname(op["path"]), exist_ok=True)
            with open(op["path"], "w", encoding="utf-8") as f:
                f.write(op["content"])
            successes.append(op["path"])
        except OSError as e:
            failures.append({"path": op["path"], "error": str(e)})

    return successes, failures
