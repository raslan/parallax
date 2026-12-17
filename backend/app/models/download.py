from datetime import datetime

from sqlalchemy import DateTime, Float, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class DownloadStatus:
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class Download(Base):
    __tablename__ = "downloads"

    id: Mapped[int] = mapped_column(primary_key=True)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=True)
    uploader: Mapped[str] = mapped_column(String(256), nullable=True)
    thumbnail_url: Mapped[str] = mapped_column(Text, nullable=True)
    duration: Mapped[float] = mapped_column(Float, nullable=True)  # seconds
    status: Mapped[str] = mapped_column(String(32), default=DownloadStatus.PENDING)
    progress: Mapped[float] = mapped_column(Float, default=0.0)  # 0.0–100.0
    speed: Mapped[str] = mapped_column(String(64), nullable=True)  # e.g. "5.00MiB/s"
    eta: Mapped[str] = mapped_column(String(32), nullable=True)  # e.g. "00:10"
    error: Mapped[str] = mapped_column(Text, nullable=True)
    output_path: Mapped[str] = mapped_column(Text, nullable=True)
    output_dir: Mapped[str] = mapped_column(Text, nullable=False)
    source_url: Mapped[str] = mapped_column(Text, nullable=True)
    playlist_id: Mapped[str] = mapped_column(String(256), nullable=True)
    playlist_title: Mapped[str] = mapped_column(Text, nullable=True)
    # JSON: format, quality, audio_only, container, trim, extra_args, subtitle_langs
    options: Mapped[str] = mapped_column(Text, nullable=True)
    show_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    started_at: Mapped[datetime] = mapped_column(DateTime, nullable=True)
    finished_at: Mapped[datetime] = mapped_column(DateTime, nullable=True)
