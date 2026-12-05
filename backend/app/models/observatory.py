from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.observatory_db import ObsBase
from app.services.common import now

# Key convention for every `rel_path` and `folder` column: stored exactly as given, relative to
# the root, NFC-normalised, no leading or trailing slash, "" for the root folder. User-data
# writers use `normalize_rel`; the scanner must write `obs_entry` keys in the same form.
#
# Every table below `obs_root` is scoped by `root_id`, and every primary key starts with it, so
# two roots may hold the same relative path without touching each other.


class ObsMeta(ObsBase):
    """Generic key/value settings (nothing per root: roots live in `obs_root`)."""

    __tablename__ = "obs_meta"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)


class ObsRoot(ObsBase):
    """One media folder Observatory browses. `path` is a realpath and never overlaps another
    root's, so one file is indexed once."""

    __tablename__ = "obs_root"
    # AUTOINCREMENT: a removed library's id is never given to a later one, so a scan or waveform
    # job still ending for the old id can never act on a new library.
    __table_args__ = {"sqlite_autoincrement": True}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    path: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    last_scan_at: Mapped[str | None] = mapped_column(String(32), nullable=True)  # ISO time
    last_scan_status: Mapped[str | None] = mapped_column(String(16), nullable=True)
    # Set when the library is removed but its favorites and names are kept; such a root is hidden
    # everywhere and its folder may be added again (which revives this row).
    removed_at: Mapped[str | None] = mapped_column(String(32), nullable=True)  # ISO time
    # Where the Audio page starts for this library (a folder path); null until chosen.
    audio_start: Mapped[str | None] = mapped_column(Text, nullable=True)


class ObsEntry(ObsBase):
    """Derived: one file under a root. Rebuildable, never referenced by user data."""

    __tablename__ = "obs_entry"
    __table_args__ = (
        Index("ix_obs_entry_folder", "root_id", "folder"),
        Index("ix_obs_entry_kind", "root_id", "kind"),
        Index("ix_obs_entry_name_key", "root_id", "name_key"),
    )

    root_id: Mapped[int] = mapped_column(
        ForeignKey("obs_root.id", ondelete="CASCADE"), primary_key=True
    )
    rel_path: Mapped[str] = mapped_column(Text, primary_key=True)
    folder: Mapped[str] = mapped_column(Text, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    # `name_key(name)`: what search matches against.
    name_key: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)  # image|video|audio
    size: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    mtime: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    duration: Mapped[float | None] = mapped_column(Float, nullable=True)
    # Audio only: `duration` is known to be the real length (see `AudioFile.length_checked`).
    length_checked: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    orientation: Mapped[int | None] = mapped_column(Integer, nullable=True)
    taken_at: Mapped[float | None] = mapped_column(Float, nullable=True)
    # When a scan first saw the file (unix seconds); null on a row from before this existed.
    added_at: Mapped[float | None] = mapped_column(Float, nullable=True)
    missing: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # The raw on-disk relative path, set only when it differs from the NFC `rel_path` (a file
    # named in NFD, e.g. from macOS); serving resolves `disk_rel or rel_path` against the root.
    disk_rel: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Live Photo pairing cache (`observatory_live.py`). On an image: `live_clip` is its paired
    # clip's `rel_path` and `live_sig` the (size, mtime) it was paired at (null = never checked).
    # On a clip: `live_of` is the image that owns it, and the listings hide it.
    live_clip: Mapped[str | None] = mapped_column(Text, nullable=True)
    live_of: Mapped[str | None] = mapped_column(Text, nullable=True)
    live_sig: Mapped[str | None] = mapped_column(Text, nullable=True)


class ObsFavorite(ObsBase):
    """Yours: keyed by root and relative path, with no foreign key to `obs_entry` or `obs_root`,
    so neither a rescan nor removing a root can ever delete it."""

    __tablename__ = "obs_favorite"

    root_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    rel_path: Mapped[str] = mapped_column(Text, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=now)


class ObsFolderAlias(ObsBase):
    """Yours: a display name for a folder; the folder itself is never renamed."""

    __tablename__ = "obs_folder_alias"

    root_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    folder: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)


class ObsFolderCover(ObsBase):
    """Yours: the chosen cover file (by relative path) and the folder's colour."""

    __tablename__ = "obs_folder_cover"

    root_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    folder: Mapped[str] = mapped_column(Text, primary_key=True)
    cover_rel_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    color: Mapped[str | None] = mapped_column(String(32), nullable=True)


class ObsFolderColor(ObsBase):
    """Derived: the dominant colour of a folder's automatic cover (`observatory_cover.py`).
    `src_sig` is the cover entry's `size:mtime` when computed; a different one is stale. A null
    `color` means the image could not be read (kept so it is not decoded again)."""

    __tablename__ = "obs_folder_color"

    root_id: Mapped[int] = mapped_column(
        ForeignKey("obs_root.id", ondelete="CASCADE"), primary_key=True
    )
    folder: Mapped[str] = mapped_column(Text, primary_key=True)
    cover_rel_path: Mapped[str] = mapped_column(Text, nullable=False)
    color: Mapped[str | None] = mapped_column(String(7), nullable=True)
    src_sig: Mapped[str] = mapped_column(Text, nullable=False)


class ObsPeaks(ObsBase):
    """Derived: waveform peaks for an audio file; `failed` stops retrying an undecodable one."""

    __tablename__ = "obs_peaks"

    root_id: Mapped[int] = mapped_column(
        ForeignKey("obs_root.id", ondelete="CASCADE"), primary_key=True
    )
    rel_path: Mapped[str] = mapped_column(Text, primary_key=True)
    buckets: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    failed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # The file's size and mtime in nanoseconds when these peaks were made; a file that differs
    # now makes them stale (recomputed, a `failed` marker included).
    src_size: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    src_mtime_ns: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
