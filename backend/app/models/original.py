from datetime import datetime

from sqlalchemy import DateTime, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class Backup(Base):
    """One file moved into `_originals/<kind>/`. No foreign key: it outlives its library."""

    __tablename__ = "original_backups"

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(8), nullable=False, index=True)
    backup_path: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    original_path: Mapped[str] = mapped_column(Text, nullable=False)
    backup_size: Mapped[int] = mapped_column(Integer, nullable=False)
    # A Live Photo's clip, moved with its photo.
    clip_backup_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    clip_size: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The exact file a job wrote in its place, if one did.
    result_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    result_size: Mapped[int | None] = mapped_column(Integer, nullable=True)
    result_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    state: Mapped[str] = mapped_column(String(8), nullable=False, default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
