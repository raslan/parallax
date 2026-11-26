import { Play } from "lucide-react";
import { formatDuration } from "@/lib/format";
import { thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";

/** One photo or video, filling its parent. A missing file stays visible, dimmed and not openable. */
export function EntryTile({
  entry,
  onOpen,
  highlighted = false,
}: {
  entry: ObsEntry;
  onOpen: (entry: ObsEntry) => void;
  /** Ring the tile for a moment: it is the file a link just took the visitor to. */
  highlighted?: boolean;
}) {
  const src = thumbnailUrl(entry.relPath, "tile");
  return (
    <button
      type="button"
      aria-label={entry.name}
      data-ob-entry={entry.relPath}
      data-highlighted={highlighted || undefined}
      aria-disabled={entry.missing || undefined}
      onClick={entry.missing ? undefined : () => onOpen(entry)}
      style={{ background: tintFor(entry.relPath) }}
      className={cn(
        "group relative h-full w-full animate-ob-rise overflow-hidden rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        entry.missing ? "cursor-not-allowed opacity-40" : "hover:animate-ob-lift",
      )}
    >
      {src && <img src={src} alt="" loading="lazy" className="size-full object-cover" />}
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
      {entry.missing && (
        <span className="absolute left-1.5 top-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] text-white">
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
  );
}
