import { Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PlayerView } from "@/types/audioPlayer";

export const ICON_BUTTON =
  "touch-target inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

/** Previous, back 5 s, play or pause, forward 5 s, next. Shared by the dock and the full-screen player. */
export function AudioTransport({ view, large = false }: { view: PlayerView; large?: boolean }) {
  return (
    <div className={cn("flex items-center", large ? "gap-5" : "gap-1.5")}>
      <button type="button" aria-label="Previous" onClick={view.onPrev} className={ICON_BUTTON}>
        <SkipBack className="size-4" />
      </button>
      <button
        type="button"
        aria-label="Back 5 seconds"
        onClick={() => view.onSkip(-5)}
        className={ICON_BUTTON}
      >
        <RotateCcw className="size-4" />
      </button>
      <button
        type="button"
        aria-label={view.playing ? "Pause" : "Play"}
        onClick={view.onToggle}
        className={cn(
          "touch-target inline-flex shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-transform hover:scale-105 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
          large ? "size-14" : "size-10",
        )}
      >
        {view.playing ? (
          <Pause className={large ? "size-6" : "size-5"} />
        ) : (
          <Play className={large ? "size-6" : "size-5"} />
        )}
      </button>
      <button
        type="button"
        aria-label="Forward 5 seconds"
        onClick={() => view.onSkip(5)}
        className={ICON_BUTTON}
      >
        <RotateCw className="size-4" />
      </button>
      <button type="button" aria-label="Next" onClick={view.onNext} className={ICON_BUTTON}>
        <SkipForward className="size-4" />
      </button>
    </div>
  );
}
