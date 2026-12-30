import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { imageApi } from "@/lib/api";
import { useLiveClips } from "@/hooks/useLiveClips";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useModalFocus } from "@/hooks/useModalFocus";
import { FileDetailsButton, FileDetailsPanel } from "@/components/FileDetails";
import { DetectionList } from "@/components/images/Detections";
import type { ImageFile } from "@/types/image";
import { formatSize } from "@/lib/format";
import { LivePhoto, LiveToggle } from "@/components/LivePhoto";
import { ZoomStage } from "@/components/ZoomStage";
import { cn } from "@/lib/utils";

/**
 * `src` overrides the image-library full-size URL for files that are not library rows (Organize);
 * such a file is never looked up as a Live Photo.
 */
export function ImageViewerModal({
  img,
  src,
  onClose,
}: {
  img: Pick<ImageFile, "id" | "path" | "filename" | "width" | "height" | "size"> &
    Partial<Pick<ImageFile, "detections">>;
  src?: string;
  onClose: () => void;
}) {
  // Without hover the card's badge list is out of reach.
  const hoverless = useMediaQuery("(hover: none)");
  const [playing, setPlaying] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const { clips } = useLiveClips(src ? [] : [img.id]);
  const live = clips[img.id] !== undefined;
  const url = src ?? imageApi.fullUrl(img.id);

  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalFocus(dialog, { onEscape: onClose });

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center outline-hidden"
    >
      {/* A click here is the mouse's Escape, so it is hidden from assistive tech. */}
      <div aria-hidden className="fixed inset-0 bg-black/80" onClick={onClose} />
      <div
        className={cn(
          "relative z-10 w-full px-safe-4 flex flex-col gap-3 max-h-dvh pt-safe-4 pb-safe-4",
          showDetails ? "max-w-7xl" : "max-w-5xl",
        )}
      >
        <div className="flex items-center justify-between">
          <p
            id={titleId}
            className="min-w-0 text-white text-sm font-medium truncate pr-4"
            title={img.path}
          >
            {img.filename}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            {live && <LiveToggle playing={playing} onToggle={() => setPlaying(!playing)} />}
            {!src && (
              <FileDetailsButton open={showDetails} onToggle={() => setShowDetails(!showDetails)} />
            )}
            <button
              onClick={onClose}
              aria-label="Close"
              className="touch-target text-white/70 hover:text-white transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="flex h-[80vh] max-h-full min-h-0 flex-col gap-3 md:flex-row">
          <div className="min-h-0 min-w-0 flex-1 touch-none">
            <ZoomStage wheel onZoomedChange={setZoomed}>
              {live ? (
                <LivePhoto
                  src={url}
                  clipSrc={imageApi.liveClipUrl(img.id)}
                  alt={img.filename}
                  playing={playing}
                  zoomed={zoomed}
                  onPlayingChange={setPlaying}
                />
              ) : (
                <img
                  src={url}
                  alt={img.filename}
                  className="pointer-events-auto! max-h-full max-w-full rounded-lg object-contain"
                />
              )}
            </ZoomStage>
          </div>
          {showDetails && (
            <FileDetailsPanel kind="image" id={img.id} className="h-1/2 md:h-auto md:w-88" />
          )}
        </div>
        <p className="text-white/50 text-xs text-center wrap-anywhere">
          {img.width && img.height ? `${img.width}×${img.height} · ` : ""}
          {formatSize(img.size)} · {img.path}
        </p>
        {hoverless && !!img.detections?.length && <DetectionList detections={img.detections} />}
      </div>
    </div>
  );
}
