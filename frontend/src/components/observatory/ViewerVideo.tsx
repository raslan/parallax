import { lazy, Suspense, useCallback, useRef } from "react";
import { Loader2 } from "lucide-react";
import type { TapControls } from "@/components/PlayerControls";
import { useSubtitleTracks } from "@/hooks/observatory/useSubtitleTracks";
import { useVideoSource } from "@/hooks/useVideoSource";
import { useVideoZoom } from "@/hooks/useVideoZoom";
import { observatoryApi } from "@/lib/api";
import { fileUrl } from "@/lib/observatoryMedia";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";

// Video.js and its skin load on first open so they stay out of the main bundle.
const VideoJsPlayer = lazy(() => import("@/components/VideoJsPlayer"));

/** The loading spinner: a strip in the viewer; with `fill`, centred over the whole panel. */
function Spinner({ fill }: { fill: boolean }) {
  return (
    <div className={cn("flex justify-center", fill ? "absolute inset-0 items-center" : "py-24")}>
      <Loader2 className="h-6 w-6 animate-spin text-white/70" aria-label="Loading" />
    </div>
  );
}

/**
 * A video's tallest size inside the viewer: the viewport less its title bar, counter and filmstrip,
 * with room to spare. A phone on its side has no height to spare, so it reserves only those.
 */
const VIDEO_FIT =
  "[&_video]:max-h-[calc(100dvh-15rem)] max-md:landscape:[&_video]:max-h-[calc(100dvh-10rem-env(safe-area-inset-bottom))]";

/**
 * With `fill` (Feed) the video is the whole screen from the first frame, the picture contained
 * inside it: a video that has not reported its size yet is otherwise a thin default-sized strip
 * that jumps when it does. Feed has no bars, so the screen is the stage.
 */
const FILL_FIT = "[&_video]:h-dvh [&_video]:w-full [&_video]:object-contain";

const OVER_DETAILS =
  "max-md:portrait:[&_video]:h-auto max-md:portrait:[&_video]:max-h-[calc(55dvh-10rem)]";

/**
 * The viewer's player for one video, prepared for the browser first when it needs it. `fill`
 * sizes the player, and the spinner before it, to the whole of the (relative) panel it is in.
 */
export function ViewerVideo({
  entry,
  rootId,
  tapControls,
  fill = false,
  overDetails = false,
  wheel,
  onZoomedChange,
}: {
  entry: ObsEntry;
  rootId: number;
  tapControls?: TapControls;
  fill?: boolean;
  /** The file details are open, below the video on an upright phone. */
  overDetails?: boolean;
  wheel: boolean;
  onZoomedChange: (zoomed: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // `useVideoSource` wants stable functions: these close over the root and change only with it.
  const prepareFn = useCallback(
    (path: string) => observatoryApi.streamPrepare(path, rootId),
    [rootId],
  );
  const statusFn = useCallback(
    (path: string) => observatoryApi.streamStatus(path, rootId),
    [rootId],
  );
  const { status, hlsUrl } = useVideoSource({
    path: entry.relPath,
    streamUrl: fileUrl(entry.relPath, rootId),
    prepareFn,
    statusFn,
  });
  const tracks = useSubtitleTracks(entry.relPath, rootId);
  const spinner = <Spinner fill={fill} />;
  const preparing = status === "checking" || status === "running";
  useVideoZoom(box, !preparing, wheel, onZoomedChange);
  if (preparing) return spinner;
  return (
    // The skin rings its whole container when it has :focus-visible, and the viewer focuses the
    // player on mount (which is keyboard modality after a file switch), so that ring reads as a
    // border around the video. Inner controls keep their own focus rings.
    <div
      ref={box}
      data-ob-player
      className={cn(
        "[&_.media-container:focus-visible]:outline-hidden",
        fill && "absolute inset-0 flex flex-col justify-center",
      )}
    >
      <Suspense fallback={spinner}>
        <VideoJsPlayer
          streamUrl={fileUrl(entry.relPath, rootId)}
          hlsUrl={hlsUrl}
          tracks={tracks}
          videoClassName={cn(fill ? FILL_FIT : VIDEO_FIT, overDetails && OVER_DETAILS)}
          tapControls={tapControls}
        />
      </Suspense>
    </div>
  );
}
