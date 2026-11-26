import { memo } from "react";
import { Pause, Play, Star } from "lucide-react";
import { formatDuration } from "@/lib/format";
import type { Sink } from "@/lib/audio/engine";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";
import { Waveform } from "./Waveform";

/**
 * One recording: play button and name, a waveform strip, its length and the favorite star.
 * The strip shows progress only on the current row. A missing file stays listed, dimmed and
 * not playable. The star only shows the flag for now; toggling arrives with the favorites work.
 */
export const AudioRow = memo(function AudioRow({
  entry,
  peaks,
  strip,
  current,
  playing,
  subscribe,
  onPlay,
  highlighted = false,
}: {
  /** Ring the row for a moment: a link just took the visitor to this file. */
  highlighted?: boolean;
  entry: ObsEntry;
  peaks: number[] | null;
  /** Draw the waveform strip (off on phones, where it does not fit and its peaks are not fetched). */
  strip: boolean;
  /** This is the file the player has loaded. */
  current: boolean;
  playing: boolean;
  /** Per-frame position; the strip follows it only while `current`, with no re-render. */
  subscribe: (sink: Sink) => () => void;
  /** Play this row, or pause it when it is the one playing. */
  onPlay: (entry: ObsEntry) => void;
}) {
  const active = current && !entry.missing;
  const showPause = active && playing;
  return (
    <div
      data-ob-audio={entry.relPath}
      data-highlighted={highlighted || undefined}
      className={cn(
        "relative flex h-14 animate-ob-rise items-center gap-3 rounded-xl px-3 py-2 sm:gap-4",
        active && "bg-foreground/5",
        entry.missing && "opacity-40",
      )}
    >
      <button
        type="button"
        aria-label={`${showPause ? "Pause" : "Play"} ${entry.name}`}
        aria-disabled={entry.missing || undefined}
        onClick={entry.missing ? undefined : () => onPlay(entry)}
        className={cn(
          "group flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-56 sm:flex-none",
          entry.missing && "cursor-not-allowed",
        )}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/15 transition-colors group-hover:bg-foreground/25">
          {showPause ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm">{entry.name}</span>
          {entry.missing && <span className="block text-2xs text-muted-foreground">Missing</span>}
        </span>
      </button>
      {strip ? (
        <div className="min-w-0 flex-1">
          <Waveform
            peaks={entry.missing ? null : peaks}
            position={0}
            duration={0}
            subscribe={active ? subscribe : undefined}
            bars={80}
          />
        </div>
      ) : (
        <div className="flex-1" />
      )}
      <span className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {formatDuration(entry.duration)}
      </span>
      <Star
        aria-label={entry.favorite ? "Favorite" : undefined}
        aria-hidden={entry.favorite ? undefined : true}
        className={cn(
          "size-4 shrink-0",
          entry.favorite ? "fill-primary text-primary" : "text-muted-foreground/40",
        )}
      />
      {highlighted && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-xl ring-4 ring-inset ring-primary motion-safe:animate-ob-ring"
        />
      )}
    </div>
  );
});
