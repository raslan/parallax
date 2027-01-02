from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class Show(Base):
    __tablename__ = "shows"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(256), unique=True, nullable=False)
    folder: Mapped[str] = mapped_column(Text, nullable=False)
    options: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    episode_order: Mapped[str] = mapped_column(Text, nullable=False, default="playlist")
    write_metadata: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_sync: Mapped[str | None] = mapped_column(Text, nullable=True)
    pending_move: Mapped[str | None] = mapped_column(Text, nullable=True)
    sources: Mapped[list["ShowSource"]] = relationship(
        order_by="ShowSource.position", cascade="all, delete-orphan"
    )


class ShowSource(Base):
    __tablename__ = "show_sources"

    id: Mapped[int] = mapped_column(primary_key=True)
    show_id: Mapped[int] = mapped_column(ForeignKey("shows.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False, default="")
    season_rule: Mapped[str] = mapped_column(String(16), nullable=False, default="fixed")
    season_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    hold_for_review: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    include_shorts: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    include_live: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    first_sync_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="all")
    first_sync_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    first_synced_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ShowVideoState:
    DOWNLOADING = "downloading"
    HELD = "held"
    FILED = "filed"
    MISSING = "missing"
    DELETED = "deleted"
    REJECTED = "rejected"
    SKIPPED = "skipped"
    FAILED = "failed"


class ShowSeason(Base):
    __tablename__ = "show_seasons"
    __table_args__ = (
        UniqueConstraint("show_id", "season"),
        UniqueConstraint("show_id", "key"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    show_id: Mapped[int] = mapped_column(ForeignKey("shows.id", ondelete="CASCADE"), index=True)
    season: Mapped[int] = mapped_column(Integer, nullable=False)
    key: Mapped[str] = mapped_column(String(128), nullable=False)
    title: Mapped[str | None] = mapped_column(String(256), nullable=True)


class ShowVideo(Base):
    __tablename__ = "show_videos"
    __table_args__ = (UniqueConstraint("show_id", "video_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    show_id: Mapped[int] = mapped_column(ForeignKey("shows.id", ondelete="CASCADE"), index=True)
    source_id: Mapped[int | None] = mapped_column(
        ForeignKey("show_sources.id", ondelete="SET NULL"), nullable=True
    )
    video_id: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False, default="")
    uploader: Mapped[str | None] = mapped_column(String(256), nullable=True)
    upload_date: Mapped[str | None] = mapped_column(String(10), nullable=True)
    duration: Mapped[float | None] = mapped_column(Float, nullable=True)
    thumbnail_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    section: Mapped[str] = mapped_column(String(16), nullable=False, default="videos")
    season: Mapped[int | None] = mapped_column(Integer, nullable=True)
    episode: Mapped[int | None] = mapped_column(Integer, nullable=True)
    path: Mapped[str | None] = mapped_column(Text, nullable=True)
    state: Mapped[str] = mapped_column(String(16), nullable=False, default="downloading")
    download_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
