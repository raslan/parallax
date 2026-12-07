import type { RefObject } from "react";
import { Play } from "lucide-react";
import { usePausedVideo } from "@/hooks/observatory/usePausedVideo";

/**
 * A large play button in the middle of the stage while the video under `root` is paused, so a
 * video the browser would not start by itself is plain to see and one tap away. Nothing over a
 * photo, or while the player is still being prepared (no video yet).
 */
export function PausedPlayButton({ root }: { root: RefObject<HTMLElement | null> }) {
  const { paused, play } = usePausedVideo(root);
  if (!paused) return null;
  return (
    <button
      type="button"
      aria-label="Play"
      onClick={play}
      // Fades in after a beat: a new video is paused for a moment before it starts by itself.
      className="touch-target absolute inset-0 z-10 m-auto flex size-16 animate-fade-in [animation-delay:400ms] [animation-fill-mode:backwards] items-center justify-center rounded-full bg-black/50 text-white transition-colors hover:bg-black/70 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Play className="h-7 w-7" aria-hidden />
    </button>
  );
}
