import { useEffect, useRef } from "react";
import { CircleDot } from "lucide-react";
import { OB_CONTROL } from "@/lib/observatoryControls";
import { fileUrl } from "@/lib/observatoryMedia";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";

export const HOLD_MS = 300;

const reducedMotion = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function LiveBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-2xs text-white",
        className,
      )}
    >
      <CircleDot className="h-3 w-3" aria-hidden />
      Live
    </span>
  );
}

export function LiveToggle({ playing, onToggle }: { playing: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={playing}
      aria-label="Play Live Photo"
      onClick={onToggle}
      className={cn(
        OB_CONTROL,
        "flex items-center gap-1 rounded-md bg-white/15 text-xs text-white transition-colors hover:bg-white/25 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-white/30",
      )}
    >
      <CircleDot className="h-3.5 w-3.5" aria-hidden />
      Live
    </button>
  );
}

/**
 * A photo that plays its clip while held. Press and hold the picture (over `HOLD_MS`) to play,
 * let go to stop; the clip is muted and is never changed. Under reduced motion a hold does
 * nothing and only the toggle plays it. The browser menu a long press would open is suppressed
 * on the picture only.
 */
export function LivePhoto({
  entry,
  clip,
  rootId,
  playing,
  zoomed,
  onPlayingChange,
}: {
  entry: ObsEntry;
  clip: string;
  rootId: number;
  playing: boolean;
  zoomed: boolean;
  onPlayingChange: (playing: boolean) => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = video.current;
    if (playing && el) void el.play().catch(() => onPlayingChange(false));
  }, [playing, onPlayingChange]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const release = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (held.current) onPlayingChange(false);
    held.current = false;
  };

  return (
    <div
      // The root fills the stage (a definite height, so the picture's max-height resolves and a
      // tall photo fits); only the picture itself takes presses, not the empty space around it.
      className="pointer-events-none relative flex h-full w-full touch-none select-none items-center justify-center [-webkit-touch-callout:none]"
      onPointerDown={(e) => {
        if (e.button !== 0 || reducedMotion() || zoomed) return;
        // A second finger before the hold fires is a pinch, not a hold.
        if (timer.current) {
          clearTimeout(timer.current);
          timer.current = null;
          return;
        }
        // Keep the pointer so a drifting finger still ends the hold on release, not on leave.
        e.currentTarget.setPointerCapture?.(e.pointerId);
        timer.current = setTimeout(() => {
          held.current = true;
          onPlayingChange(true);
        }, HOLD_MS);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <img
        src={fileUrl(entry.relPath, rootId)}
        alt={entry.name}
        decoding="async"
        draggable={false}
        className="pointer-events-auto! max-h-full max-w-full object-contain"
      />
      {playing && (
        <video
          ref={video}
          src={fileUrl(clip, rootId)}
          muted
          playsInline
          autoPlay
          aria-hidden
          data-testid="live-clip"
          onEnded={() => onPlayingChange(false)}
          onPause={() => onPlayingChange(false)}
          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
        />
      )}
    </div>
  );
}
