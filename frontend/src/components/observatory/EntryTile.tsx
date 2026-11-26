import { Folder, Play } from "lucide-react";
import { formatDuration } from "@/lib/format";
import { entryAspect, thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";
import { FavoriteStar } from "./FavoriteStar";
import { LiveBadge } from "./LivePhoto";
import { Thumb } from "./Thumb";

/**
 * One photo or video, filling its parent. A missing file stays visible, dimmed and not openable,
 * but can still be un-starred. The star and the folder label are siblings of the open button
 * (a button cannot hold a button); they show on hover or focus, and always on touch.
 */
export function EntryTile({
  entry,
  onOpen,
  highlighted = false,
  onToggleFavorite,
  folder,
}: {
  entry: ObsEntry;
  onOpen: (entry: ObsEntry) => void;
  /** Ring the tile for a moment: it is the file a link just took the visitor to. */
  highlighted?: boolean;
  /** Adds the favorite star. */
  onToggleFavorite?: (entry: ObsEntry) => void;
  /** Adds a label with the folder this entry lives in, which opens that folder. */
  folder?: { label: string; onOpen: () => void };
}) {
  const src = entry.missing ? null : thumbnailUrl(entry.relPath, 480);
  return (
    <div
      style={{ background: tintFor(entry.relPath) }}
      className={cn(
        "group relative h-full w-full animate-ob-rise overflow-hidden rounded-xl",
        entry.missing ? "opacity-40" : "hover:animate-ob-lift",
      )}
    >
      <button
        type="button"
        aria-label={entry.name}
        data-ob-entry={entry.relPath}
        data-highlighted={highlighted || undefined}
        aria-disabled={entry.missing || undefined}
        onClick={entry.missing ? undefined : () => onOpen(entry)}
        className={cn(
          "absolute inset-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          entry.missing && "cursor-not-allowed",
        )}
      >
        {src && <Thumb src={src} aspect={entryAspect(entry)} />}
        {entry.kind === "video" && !entry.missing && (
          <span className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] text-white">
            <Play className="h-3 w-3" aria-hidden />
            {formatDuration(entry.duration)}
          </span>
        )}
        {highlighted && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-xl ring-4 ring-inset ring-primary motion-safe:animate-ob-ring"
          />
        )}
        {entry.liveClip && !entry.missing && <LiveBadge className="absolute bottom-1.5 left-1.5" />}
        {entry.missing && (
          <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] text-white">
            Missing
          </span>
        )}
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 truncate px-2 pb-1.5 pt-6 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100 touch:opacity-100"
          style={{ backgroundImage: "var(--ob-scrim)" }}
        >
          {entry.name}
        </span>
      </button>
      {onToggleFavorite && (
        <FavoriteStar
          favorite={entry.favorite}
          label={entry.name}
          reveal
          onToggle={() => onToggleFavorite(entry)}
          className="absolute right-1.5 top-1.5 bg-black/40 text-white"
        />
      )}
      {folder && (
        <button
          type="button"
          aria-label={`Open folder ${folder.label}`}
          onClick={folder.onOpen}
          className="absolute left-1.5 top-1.5 flex max-w-[70%] items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] text-white opacity-0 transition-opacity focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 group-focus-within:opacity-100 touch:opacity-100"
        >
          <Folder className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{folder.label}</span>
        </button>
      )}
    </div>
  );
}
