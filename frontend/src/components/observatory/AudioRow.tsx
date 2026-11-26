import { memo } from "react";
import { Folder, Pause, Play } from "lucide-react";
import { formatDuration } from "@/lib/format";
import type { Sink } from "@/lib/audio/engine";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";
import { FavoriteStar } from "./FavoriteStar";
import { Waveform } from "./Waveform";

/**
 * One recording: play button and name, its length and the favorite star. The row is name and
 * star only; a waveform strip is drawn solely for the file the player has loaded (and only when
 * there is room), so a listing requests no peaks. A missing file stays listed, dimmed and not
 * playable but can still be un-starred.
 */
export const AudioRow = memo(function AudioRow({
  entry,
  peaks,
  strip,
  current,
  playing,
  subscribe,
  onPlay,
  onToggleFavorite,
  folder,
  highlighted = false,
}: {
  /** Star or un-star this recording. */
  onToggleFavorite: () => void;
  /** Adds a label with the folder this recording lives in, which opens that folder. */
  folder?: { label: string; onOpen: () => void };
  /** Ring the row for a moment: a link just took the visitor to this file. */
  highlighted?: boolean;
  entry: ObsEntry;
  peaks: number[] | null;
  /** There is room for the waveform (off on phones); it still draws only for the current row. */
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
        "group/row relative flex h-14 animate-ob-rise items-center gap-3 rounded-xl px-3 py-2 sm:gap-4",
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
          "group flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          entry.missing && "cursor-not-allowed",
        )}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/15 transition-colors group-hover:bg-foreground/25">
          {showPause ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm" title={entry.name}>
            {entry.name}
          </span>
          {entry.missing && <span className="block text-2xs text-muted-foreground">Missing</span>}
        </span>
      </button>
      {/* The strip slot is reserved on every row (empty unless this file plays), so the name,
          length and star never jump when playback moves from one row to another. */}
      {strip && (
        <div className="min-w-0 flex-1">
          {active ? (
            <Waveform
              peaks={entry.missing ? null : peaks}
              position={0}
              duration={0}
              subscribe={subscribe}
              bars={80}
            />
          ) : (
            <span aria-hidden className="block h-8" />
          )}
        </div>
      )}
      <span className="ml-auto flex shrink-0 items-center gap-3 sm:gap-4">
        <span className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
          {formatDuration(entry.duration)}
        </span>
        {folder && (
          <button
            type="button"
            aria-label={`Open folder ${folder.label}`}
            onClick={folder.onOpen}
            className="flex max-w-32 shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs text-muted-foreground opacity-0 transition-opacity focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover/row:opacity-100 group-focus-within/row:opacity-100 touch:opacity-100"
          >
            <Folder className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{folder.label}</span>
          </button>
        )}
        <FavoriteStar
          favorite={entry.favorite}
          label={entry.name}
          onToggle={onToggleFavorite}
          className={entry.favorite ? undefined : "text-muted-foreground/60"}
        />
      </span>
      {highlighted && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-xl ring-4 ring-inset ring-primary motion-safe:animate-ob-ring"
        />
      )}
    </div>
  );
});
