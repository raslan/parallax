from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Integer,
    LargeBinary,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.observatory_db import ObsBase
from app.services.common import now

# Key convention for every `rel_path` and `folder` column: relative to the library folder,
# NFC-normalised, no leading or trailing slash, "" for the top (`normalize_rel`). Every primary key
# starts with `folder_id`, the shared LibraryFolder id.
#
# The tables of the old root-keyed layout (`obs_root`, `obs_entry`, `obs_favorite`, ...) are no
# longer modelled. A file that has them keeps them untouched, as the owner's safety net.


class ObsMeta(ObsBase):
    __tablename__ = "obs_meta"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)


# Yours: no foreign key, so removing a folder keeps them and only forgetting it deletes them.


class ObsLibFavorite(ObsBase):
    __tablename__ = "obs_lib_favorite"

    folder_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    rel_path: Mapped[str] = mapped_column(Text, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=now)
    size: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    byte_hash: Mapped[str | None] = mapped_column(String(32), nullable=True)


class ObsLibAlias(ObsBase):
    __tablename__ = "obs_lib_alias"

    folder_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    folder: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)


class ObsLibCover(ObsBase):
    __tablename__ = "obs_lib_cover"

    folder_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    folder: Mapped[str] = mapped_column(Text, primary_key=True)
    cover_rel_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    color: Mapped[str | None] = mapped_column(String(32), nullable=True)


# Derived, keyed by the folder id and rebuilt on demand; removing a folder deletes them.


class ObsLibColor(ObsBase):
    """The dominant colour of a folder's automatic cover. `src_sig` is the cover file's
    `size:mtime` when computed; a different one is stale. A null `color` means unreadable."""

    __tablename__ = "obs_lib_color"

    folder_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    folder: Mapped[str] = mapped_column(Text, primary_key=True)
    cover_rel_path: Mapped[str] = mapped_column(Text, nullable=False)
    color: Mapped[str | None] = mapped_column(String(7), nullable=True)
    src_sig: Mapped[str] = mapped_column(Text, nullable=False)


class ObsLibPeaks(ObsBase):
    """Waveform peaks of an audio file; `failed` stops retrying an undecodable one, and a file whose
    size or mtime (nanoseconds) differs now makes them stale."""

    __tablename__ = "obs_lib_peaks"

    folder_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    rel_path: Mapped[str] = mapped_column(Text, primary_key=True)
    buckets: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    failed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    src_size: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    src_mtime_ns: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
