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


def _move_sidecars(src_path: str, dest_path: str) -> None:
    src_stem, dest_stem = os.path.splitext(src_path)[0], os.path.splitext(dest_path)[0]
    folder = os.path.dirname(src_path)
    for name in os.listdir(folder):
        full = os.path.join(folder, name)
        if full.startswith(src_stem + ".") and name.lower().endswith(SUBTITLE_EXTENSIONS):
            shutil.move(full, dest_stem + full[len(src_stem) :])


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
    name = renamer.tv_file_name(
        show.name, None, season, episode, title, os.path.splitext(src_path)[1]
    )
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
