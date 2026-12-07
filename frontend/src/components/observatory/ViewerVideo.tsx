import { lazy, Suspense, useCallback } from "react";
import { Loader2 } from "lucide-react";
import type { TapControls } from "@/components/PlayerControls";
import { useSubtitleTracks } from "@/hooks/observatory/useSubtitleTracks";
import { useVideoSource } from "@/hooks/useVideoSource";
import { observatoryApi } from "@/lib/api";
import { fileUrl } from "@/lib/observatoryMedia";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";

// Video.js and its skin load on first open so they stay out of the main bundle.
const VideoJsPlayer = lazy(() => import("@/components/VideoJsPlayer"));

/** The loading spinner: a strip in the viewer; with `fill`, the whole space it is given. */
function Spinner({ fill }: { fill: boolean }) {
  return (
    <div className={cn("flex justify-center", fill ? "flex-1 items-center" : "py-24")}>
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

/** The viewer's player for one video, prepared for the browser first when it needs it. */
export function ViewerVideo({
  entry,
  rootId,
  tapControls,
  videoClassName = VIDEO_FIT,
  fillWhileLoading = false,
}: {
  entry: ObsEntry;
  rootId: number;
  tapControls?: TapControls;
  /** The video's height cap; the default leaves room for the viewer's title bar and filmstrip. */
  videoClassName?: string;
  /** Loading fills the space the viewer gives (Feed), instead of a strip in the middle of it. */
  fillWhileLoading?: boolean;
}) {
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
  const spinner = <Spinner fill={fillWhileLoading} />;
  if (status === "checking" || status === "running") return spinner;
  return (
    // The skin rings its whole container when it has :focus-visible, and the viewer focuses the
    // player on mount (which is keyboard modality after a file switch), so that ring reads as a
    // border around the video. Inner controls keep their own focus rings.
    <div
      data-ob-player
      className={cn(
        "[&_.media-container:focus-visible]:outline-hidden",
        // Taking the whole panel is what lets the loading spinner inside it do the same.
        fillWhileLoading && "flex flex-1 flex-col justify-center",
      )}
    >
      <Suspense fallback={spinner}>
        <VideoJsPlayer
          streamUrl={fileUrl(entry.relPath, rootId)}
          hlsUrl={hlsUrl}
          tracks={tracks}
          videoClassName={videoClassName}
          tapControls={tapControls}
        />
      </Suspense>
    </div>
  );
}
