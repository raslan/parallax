from datetime import datetime
from typing import ClassVar

from sqlalchemy import DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class LibraryFolder(Base):
    __tablename__ = "library_folders"
    # A forgotten folder's id must never go to a new one: Observatory favorites, names and covers
    # are keyed by it.
    __table_args__: ClassVar = {"sqlite_autoincrement": True}

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    path: Mapped[str] = mapped_column(String(1024), nullable=False, unique=True)
    obs_media_start: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    obs_audio_start: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    # Set when the folder was removed but kept: its libraries are gone, the row waits for Restore.
    removed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    removed_kinds: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
