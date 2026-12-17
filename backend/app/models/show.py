from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, func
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
