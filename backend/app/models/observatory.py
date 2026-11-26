from datetime import datetime

from sqlalchemy import Boolean, DateTime, Float, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.observatory_db import ObsBase
from app.services.common import now

# Key convention for every `rel_path` and `folder` column: stored exactly as given, relative to
# the root, NFC-normalised, no leading or trailing slash, "" for the root folder. User-data
# writers use `normalize_rel`; the scanner must write `obs_entry` keys in the same form.


class ObsMeta(ObsBase):
    __tablename__ = "obs_meta"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)


class ObsEntry(ObsBase):
    """Derived: one file under the root. Rebuildable, never referenced by user data."""

    __tablename__ = "obs_entry"

    rel_path: Mapped[str] = mapped_column(Text, primary_key=True)
    folder: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    name: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    # `name_key(name)`: what search matches against (null only until the startup backfill).
    name_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    kind: Mapped[str] = mapped_column(String(16), nullable=False, index=True)  # image|video|audio
    size: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    mtime: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    duration: Mapped[float | None] = mapped_column(Float, nullable=True)
    orientation: Mapped[int | None] = mapped_column(Integer, nullable=True)
    taken_at: Mapped[float | None] = mapped_column(Float, nullable=True)
    missing: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # The raw on-disk relative path, set only when it differs from the NFC `rel_path` (a file
    # named in NFD, e.g. from macOS); serving resolves `disk_rel or rel_path` against the root.
    disk_rel: Mapped[str | None] = mapped_column(Text, nullable=True)


class ObsFavorite(ObsBase):
    """Yours: keyed by relative path, no foreign key to `obs_entry`, so a rescan can't orphan it."""

    __tablename__ = "obs_favorite"

    rel_path: Mapped[str] = mapped_column(Text, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=now)


class ObsFolderAlias(ObsBase):
    """Yours: a display name for a folder; the folder itself is never renamed."""

    __tablename__ = "obs_folder_alias"

    folder: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)


class ObsFolderCover(ObsBase):
    """Yours: the chosen cover file (by relative path) and the folder's colour."""

    __tablename__ = "obs_folder_cover"

    folder: Mapped[str] = mapped_column(Text, primary_key=True)
    cover_rel_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    color: Mapped[str | None] = mapped_column(String(32), nullable=True)


class ObsPeaks(ObsBase):
    """Derived: waveform peaks for an audio file; `failed` stops retrying an undecodable one."""

    __tablename__ = "obs_peaks"

    rel_path: Mapped[str] = mapped_column(Text, primary_key=True)
    buckets: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    failed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
