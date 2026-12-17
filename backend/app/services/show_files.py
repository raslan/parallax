"""Putting a downloaded video into its season folder with its NFO and artwork."""

import os
import shutil

from sqlalchemy.orm import Session

from app.models.show import Show, ShowSeason, ShowVideo
from app.services import artwork, nfo, renamer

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


def _move_sidecars(src_path: str, dest_path: str) -> None:
    src_stem = os.path.splitext(os.path.basename(src_path))[0]
    dest_stem = os.path.splitext(dest_path)[0]
    folder = os.path.dirname(src_path)
    for name in sidecars(folder, os.path.basename(src_path)):
        shutil.move(os.path.join(folder, name), dest_stem + name[len(src_stem) :])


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


def file_video(db: Session, show: Show, video: ShowVideo, src_path: str) -> str:
    """Moves the downloaded file into its season folder, names it SxxExx and writes the NFOs."""
    season, episode = video.season or 1, video.episode or 1
    folder = season_dir(show.folder, season)
    was_new = not os.path.isdir(folder)
    os.makedirs(folder, exist_ok=True)
    _write_season_nfo(db, show, season, folder, was_new)

    title = (video.title or "").strip() or f"Episode {episode}"
    name = _episode_file_name(show.name, season, episode, title, os.path.splitext(src_path)[1])
    final = _free_path(folder, name)
    shutil.move(src_path, final)
    _move_sidecars(src_path, final)

    _write(
        os.path.splitext(final)[0] + ".nfo",
        nfo.build_episode_nfo(
            title=title,
            show_title=show.name,
            season=season,
            episode=episode,
            aired=video.upload_date,
        ),
    )
    if show.write_metadata:
        _write_show_metadata(show, video, final, season)
    video.path = final
    return final
