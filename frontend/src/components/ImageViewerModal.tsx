import { useEffect } from "react";
import { X } from "lucide-react";
import { imageApi } from "@/lib/api";
import type { ImageFile } from "@/types/image";
import { formatSize } from "@/lib/format";
import { ZoomStage } from "@/components/ZoomStage";

const noop = () => {};

/** `src` overrides the image-library full-size URL for files that are not library rows (Organize). */
export function ImageViewerModal({
  img,
  src,
  detail,
  onClose,
}: {
  img: Pick<ImageFile, "id" | "path" | "filename" | "width" | "height" | "size">;
  src?: string;
  detail?: React.ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center" onClick={onClose}>
      <div className="fixed inset-0 bg-black/80" />
      <div
        className="relative z-10 max-w-5xl w-full px-safe-4 flex flex-col gap-3 max-h-dvh pt-safe-4 pb-safe-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <p className="min-w-0 text-white text-sm font-medium truncate pr-4" title={img.path}>
            {img.filename}
          </p>
          <button
            onClick={onClose}
            aria-label="Close"
            className="touch-target text-white/70 hover:text-white transition-colors shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="h-[80vh] max-h-full min-h-0 touch-none">
          <ZoomStage wheel onZoomedChange={noop}>
            <img
              src={src ?? imageApi.fullUrl(img.id)}
              alt={img.filename}
              className="pointer-events-auto! max-h-full max-w-full rounded-lg object-contain"
            />
          </ZoomStage>
        </div>
        <p className="text-white/50 text-xs text-center wrap-anywhere">
          {img.width && img.height ? `${img.width}×${img.height} · ` : ""}
          {formatSize(img.size)} · {img.path}
        </p>
        {detail}
      </div>
    </div>
  );
}
