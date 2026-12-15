from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ImageStatus:
    PENDING = "pending"
    SCANNED = "scanned"
    QUARANTINED = "quarantined"
    FAILED = "failed"


class ImageFile(Base):
    __tablename__ = "images"

    id: Mapped[int] = mapped_column(primary_key=True)
    library_id: Mapped[int] = mapped_column(ForeignKey("image_libraries.id"), nullable=False)
    path: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    filename: Mapped[str] = mapped_column(String(512), nullable=False)
    extension: Mapped[str] = mapped_column(String(16), nullable=False)
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=True)
    height: Mapped[int] = mapped_column(Integer, nullable=True)
    exif_date: Mapped[float] = mapped_column(Float, nullable=True)
    file_mtime: Mapped[float] = mapped_column(Float, nullable=True)
    exif_gps: Mapped[str] = mapped_column(Text, nullable=True)
    exif_camera: Mapped[str] = mapped_column(String(256), nullable=True)
    orientation: Mapped[int | None] = mapped_column(Integer, nullable=True)
    live_clip: Mapped[str | None] = mapped_column(Text, nullable=True)
    phash: Mapped[int] = mapped_column(Integer, nullable=True)
    clip_embedding: Mapped[str] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default=ImageStatus.PENDING)
    scan_error: Mapped[str] = mapped_column(Text, nullable=True)
    scanned_at: Mapped[datetime] = mapped_column(DateTime, nullable=True)
    # Set whenever a NudeNet pass runs on this row (clean or not), so an
    # on-demand content scan can skip rows already checked — a zero-detection
    # row is otherwise indistinguishable from a never-scanned one.
    content_scanned_at: Mapped[datetime] = mapped_column(DateTime, nullable=True)
    # On a quarantined original: the exact file Image Compress or Upscale wrote in its place
    # (path, size, sha256), so Restore can delete that file and nothing else. Empty otherwise.
    restore_result_path: Mapped[str] = mapped_column(Text, nullable=True)
    restore_result_size: Mapped[int] = mapped_column(Integer, nullable=True)
    restore_result_hash: Mapped[str] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, server_default=func.now(), onupdate=func.now()
    )


class ImageDetection(Base):
    __tablename__ = "image_detections"

    id: Mapped[int] = mapped_column(primary_key=True)
    image_id: Mapped[int] = mapped_column(ForeignKey("images.id"), nullable=False)
    label: Mapped[str] = mapped_column(String(64), nullable=False)
    confidence: Mapped[float] = mapped_column(Float, nullable=False)
    bbox_json: Mapped[str] = mapped_column(Text, nullable=True)
