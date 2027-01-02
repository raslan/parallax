"""Putting a downloaded video into its season folder with its NFO and artwork."""

import os
import shutil
from collections.abc import Callable

from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowVideo
from app.services import artwork, nfo, renamer
from app.services.observatory_repath import follow_moves
from app.services.path_map import PathMap

SUBTITLE_EXTENSIONS = (".srt", ".vtt", ".ass")


def season_dir(show_folder: str, season: int) -> str:
    return os.path.join(show_folder, renamer.tv_season_folder_name(season))


def pending_dir(show_folder: str) -> str:
    path = os.path.join(show_folder, ".pending")
    os.makedirs(path, exist_ok=True)
    for marker in (".ignore", ".nomedia"):
        marker_path = os.path.join(path, marker)
        if not os.path.exists(marker_path):
            open(marker_path, "w").close()
    return path


def _write(path: str, content: str) -> None:
    with open(path, "w", encoding="utf-8") as f:
        f.write(content)


def _free_path(folder: str, name: str) -> str:
    stem, ext = os.path.splitext(name)
    path = os.path.join(folder, name)
    n = 2
    while os.path.exists(path):
        path = os.path.join(folder, f"{stem} ({n}){ext}")
        n += 1
    return path


def sidecars(
    folder: str, video_name: str, extensions: tuple[str, ...] = SUBTITLE_EXTENSIONS
) -> list[str]:
    """Names of the files beside a video that are its own: stem.ext or stem.lang.ext, never one
    that starts with a longer-named sibling video's stem."""
    stem = os.path.splitext(video_name)[0]
    names = os.listdir(folder)
    others = [os.path.splitext(n)[0] for n in names if not n.lower().endswith(extensions)]
    others = [o for o in others if o != stem and o.startswith(stem + ".")]
    return [
        n
        for n in names
        if n != video_name
        and n.startswith(stem + ".")
        and n.lower().endswith(extensions)
        and n[len(stem) + 1 :].count(".") <= 1
        and not any(n.startswith(o + ".") for o in others)
    ]


def _fit(text: str, room: int) -> str:
    return text.encode()[: max(room, 0)].decode(errors="ignore").rstrip()


def _episode_file_name(show_name: str, season: int, episode: int, title: str, ext: str) -> str:
    """The SxxExx file name, trimmed to leave room for a ' (N)' suffix and a subtitle's
    '.lang.ext' inside the 255 bytes a file name may take."""
    show_part, title_part = renamer.safe_name(show_name), renamer.safe_name(title)
    joint = f" - S{season:02d}E{episode:02d} - "
    room = 255 - len(ext.encode()) - 24 - len(joint)
    title_part = _fit(title_part, room - len(show_part.encode()))
    show_part = _fit(show_part, room - len(title_part.encode()))
    return f"{show_part}{joint}{title_part}{ext}"


def _write_season_nfo(db: Session, show: Show, season: int, folder: str, was_new: bool) -> None:
    path = os.path.join(folder, "season.nfo")
    if not was_new and os.path.exists(path):
        return
    row = db.query(ShowSeason).filter_by(show_id=show.id, season=season).first()
    _write(path, nfo.build_season_nfo((row.title if row else None) or f"Season {season}", season))


def _write_show_metadata(show: Show, video: ShowVideo, final: str, season: int) -> None:
    tvshow = os.path.join(show.folder, "tvshow.nfo")
    if not os.path.exists(tvshow):
        _write(
            tvshow,
            nfo.build_tvshow_nfo(title=show.name, premiered=video.upload_date, with_artwork=True),
        )
    if all(os.path.exists(p) for p, _ in artwork.artwork_paths(show.folder, season)):
        return
    for path, data in artwork.generate_show_artwork(final, show.folder, show.name, season):
        if not os.path.exists(path):
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f:
                f.write(data)


class Journal:
    """What a batch of moves did on disk, so a failure can put it all back."""

    def __init__(self) -> None:
        self.moved: list[tuple[str, str]] = []
        self.made_dirs: list[str] = []
        self.made_files: list[str] = []
        self.overwritten: dict[str, str] = {}
        self.renamed: list[tuple[str, str]] = []
        self.made_trees: list[str] = []  # copies made under a name of our own, whole folders

    def rename(self, src: str, dest: str) -> None:
        """Renames a folder to a name that is free or an empty folder, or fails."""
        os.rename(src, dest)
        self.renamed.append((src, dest))

    def move(self, src: str, dest: str) -> None:
        there = os.path.lexists(dest)
        try:
            shutil.move(src, dest)
        except OSError:
            # A move to another drive is a copy, which can stop half way.
            if not there and os.path.lexists(src):
                _best_effort(lambda: os.remove(dest))
            raise
        self.moved.append((src, dest))

    def write(self, path: str, text: str) -> None:
        if os.path.exists(path):
            with open(path, encoding="utf-8", errors="replace") as f:
                self.overwritten[path] = f.read()
        else:
            self.made_files.append(path)
        _write(path, text)

    def follow(self) -> None:
        """Move stars along once the records are committed, one move at a time, in disk order."""
        for src, dest in self.moved:
            if os.path.isdir(dest):
                follow_moves(PathMap(dirs={src: dest}))
            elif not dest.endswith((".nfo", *SUBTITLE_EXTENSIONS)):
                follow_moves(PathMap(files={src: dest}))

    def undo(self) -> None:
        for path, text in self.overwritten.items():
            _best_effort(lambda path=path, text=text: _write(path, text))
        for path in self.made_files:
            _best_effort(lambda path=path: os.remove(path))
        for src, dest in reversed(self.moved):
            _best_effort(lambda src=src, dest=dest: shutil.move(dest, src))
        # Not shutil.move: it would put the folder inside one that exists again.
        for src, dest in reversed(self.renamed):
            _best_effort(lambda src=src, dest=dest: os.rename(dest, src))
        for tree in self.made_trees:
            _best_effort(lambda tree=tree: shutil.rmtree(tree))
        for folder in reversed(self.made_dirs):
            _best_effort(lambda folder=folder: os.rmdir(folder))


def _best_effort(act) -> None:
    try:
        act()
    except OSError:
        pass


def _title(video: ShowVideo, episode: int) -> str:
    return (video.title or "").strip() or f"Episode {episode}"


def _episode_nfo(show: Show, video: ShowVideo, season: int, episode: int) -> str:
    return nfo.build_episode_nfo(
        title=_title(video, episode),
        show_title=show.name,
        season=season,
        episode=episode,
        aired=video.upload_date,
    )


def _new_season_folder(
    db: Session, show: Show, video: ShowVideo, season: int, final: str, journal: Journal
) -> None:
    _write_season_nfo(db, show, season, os.path.dirname(final), True)
    journal.made_files.append(os.path.join(os.path.dirname(final), "season.nfo"))
    if not show.write_metadata:
        return
    before = {p for p, _ in artwork.artwork_paths(show.folder, season) if os.path.exists(p)}
    _write_show_metadata(show, video, final, season)
    journal.made_files += [
        p
        for p, _ in artwork.artwork_paths(show.folder, season)
        if p not in before and os.path.exists(p)
    ]


def relocate(
    db: Session, show: Show, video: ShowVideo, season: int, episode: int, journal: Journal
) -> str:
    """Moves a filed video, its own subtitles and NFO to the SxxExx name in a season folder and
    rewrites the NFO. Everything done is noted in the journal. The record is left to the caller."""
    src = video.path or ""
    folder = season_dir(show.folder, season)
    made = not os.path.isdir(folder)
    if made:
        os.makedirs(folder)
        journal.made_dirs.append(folder)
    src_dir, src_name = os.path.split(src)
    own = sidecars(src_dir, src_name, (".nfo", *SUBTITLE_EXTENSIONS))
    name = _episode_file_name(
        show.name, season, episode, _title(video, episode), os.path.splitext(src_name)[1]
    )
    final = _free_path(folder, name)
    src_stem, final_stem = os.path.splitext(src_name)[0], os.path.splitext(final)[0]
    pairs = [(src, final)] + [
        (os.path.join(src_dir, n), final_stem + n[len(src_stem) :]) for n in own
    ]
    for a, b in pairs:
        shutil.move(a, b)
        journal.moved.append((a, b))
    nfo_path = final_stem + ".nfo"
    if os.path.exists(nfo_path):
        with open(nfo_path, encoding="utf-8") as f:
            journal.overwritten[nfo_path] = f.read()
    else:
        journal.made_files.append(nfo_path)
    _write(nfo_path, _episode_nfo(show, video, season, episode))
    if made:
        _new_season_folder(db, show, video, season, final, journal)
    return final


def renamed_path(show: Show, video: ShowVideo, season: int, episode: int) -> str:
    """Where `relocate` would put the video, for a record whose file is gone."""
    name = _episode_file_name(
        show.name, season, episode, _title(video, episode), os.path.splitext(video.path or "")[1]
    )
    return os.path.join(season_dir(show.folder, season), name)


def rewrite_season_nfo(show: Show, season: int, title: str | None, journal: Journal) -> None:
    """Gives a season folder's NFO its new number; a folder without one is left alone."""
    path = os.path.join(season_dir(show.folder, season), "season.nfo")
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        journal.overwritten[path] = f.read()
    _write(path, nfo.build_season_nfo(title or f"Season {season}", season))


def stash(video: ShowVideo, folder: str, journal: Journal) -> str:
    """Moves a filed video and its own sidecars into an empty folder, keeping their names, so a
    batch of renames never meets a name still in use. Returns the video's new path."""
    src_dir, src_name = os.path.split(video.path or "")
    names = [src_name, *sidecars(src_dir, src_name, (".nfo", *SUBTITLE_EXTENSIONS))]
    os.makedirs(folder)
    journal.made_dirs.append(folder)
    for name in names:
        shutil.move(os.path.join(src_dir, name), os.path.join(folder, name))
        journal.moved.append((os.path.join(src_dir, name), os.path.join(folder, name)))
    return os.path.join(folder, src_name)


def file_video(
    db: Session,
    show: Show,
    video: ShowVideo,
    src_path: str,
    placing: Callable[[str], None] | None = None,
) -> str:
    """Moves the downloaded file into its season folder, names it SxxExx and writes the NFOs.
    A failure puts the file back. `placing` is told where the file goes before it moves."""
    journal = Journal()
    try:
        return _file_video(db, show, video, src_path, placing, journal)
    except BaseException:
        journal.undo()
        raise


def _file_video(
    db: Session,
    show: Show,
    video: ShowVideo,
    src_path: str,
    placing: Callable[[str], None] | None,
    journal: Journal,
) -> str:
    season, episode = video.season or 1, video.episode or 1
    folder = season_dir(show.folder, season)
    was_new = not os.path.isdir(folder)
    os.makedirs(folder, exist_ok=True)
    season_nfo = os.path.join(folder, "season.nfo")
    if was_new:
        journal.made_dirs.append(folder)
    if not os.path.exists(season_nfo):
        journal.made_files.append(season_nfo)
    _write_season_nfo(db, show, season, folder, was_new)

    name = _episode_file_name(
        show.name, season, episode, _title(video, episode), os.path.splitext(src_path)[1]
    )
    src_dir, src_name = os.path.split(src_path)
    placed = src_path == video.path and src_dir == folder
    if placed and src_name.startswith(os.path.splitext(name)[0]):
        final = src_path
    else:
        final = _free_path(folder, name)
        if placing:
            placing(final)
        src_stem, final_stem = os.path.splitext(src_name)[0], os.path.splitext(final)[0]
        # The video goes last, so a stop on the way never leaves its subtitles behind.
        for own in sidecars(src_dir, src_name):
            journal.move(os.path.join(src_dir, own), final_stem + own[len(src_stem) :])
        journal.move(src_path, final)

    journal.write(os.path.splitext(final)[0] + ".nfo", _episode_nfo(show, video, season, episode))
    if show.write_metadata:
        _write_show_metadata(show, video, final, season)
    video.path = final
    return final
