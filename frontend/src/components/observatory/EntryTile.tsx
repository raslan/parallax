import type { CSSProperties } from "react";
import { Folder, Play } from "lucide-react";
import { formatDuration } from "@/lib/format";
import { entryAspect, thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";
import { FavoriteStar } from "./FavoriteStar";
import { LiveBadge } from "./LivePhoto";
import { Thumb } from "./Thumb";

/**
 * One photo or video: the thumbnail with its badges, and the file's name under it (a single
 * truncated line; its full name is the title). A missing file stays visible, dimmed and not
 * openable, but can still be un-starred. The star and folder label are siblings of the open
 * button (a button cannot hold a button); they show on hover or focus, and always on touch.
 */
export function EntryTile({
  entry,
  rootId,
  onOpen,
  highlighted = false,
  enterIndex = 0,
  onToggleFavorite,
  folder,
}: {
  entry: ObsEntry;
  /** The library the file is in (its thumbnail is read from there). */
  rootId: number;
  onOpen: (entry: ObsEntry) => void;
  /** Ring the tile for a moment: it is the file a link just took the visitor to. */
  highlighted?: boolean;
  /** Position in the list: drives the short, capped enter stagger. */
  enterIndex?: number;
  /** Adds the favorite star. */
  onToggleFavorite?: (entry: ObsEntry) => void;
  /** Adds a label with the folder this entry lives in, which opens that folder. */
  folder?: { label: string; onOpen: () => void };
}) {
  const src = entry.missing ? null : thumbnailUrl(entry.relPath, 480, rootId);
  const style = { "--stagger": Math.min(enterIndex, 4) } as CSSProperties;
  return (
    <div
      style={style}
      className={cn(
        "group relative h-full w-full animate-ob-rise stagger",
        entry.missing ? "opacity-40" : "ob-lift",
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
          "flex h-full w-full flex-col text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
          entry.missing && "cursor-not-allowed",
        )}
      >
        <span
          style={{ background: tintFor(entry.relPath) }}
          className="relative min-h-0 w-full flex-1 overflow-hidden rounded-xl"
        >
          {src && <Thumb src={src} aspect={entryAspect(entry)} />}
          {entry.kind === "video" && !entry.missing && (
            <span className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-2xs text-white">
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
          {entry.liveClip && !entry.missing && (
            <LiveBadge className="absolute bottom-1.5 left-1.5" />
          )}
          {entry.missing && (
            <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-2xs text-white">
              Missing
            </span>
          )}
        </span>
        <span
          className="block w-full shrink-0 truncate px-1.5 pb-0.5 pt-1 text-2xs text-muted-foreground"
          title={entry.name}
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
          className={cn(
            "touch-target absolute left-1.5 top-1.5 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-2xs text-white opacity-0 transition-opacity focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 group-focus-within:opacity-100 touch:opacity-100",
            // A narrow tile has the star in the other corner: stop short of it.
            onToggleFavorite ? "max-w-[min(70%,calc(100%-3rem))]" : "max-w-[70%]",
          )}
        >
          <Folder className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{folder.label}</span>
        </button>
      )}
    </div>
  );
}
