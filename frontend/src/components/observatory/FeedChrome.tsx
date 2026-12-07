import type { ReactNode } from "react";
import { X } from "lucide-react";
import { FavoriteStar } from "@/components/observatory/FavoriteStar";
import { FeedToggle } from "@/components/observatory/FeedToggle";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";

/**
 * What Feed lays over the picture: the file's name as a title and its folder under it (bottom
 * left), the star, the Feed toggle and any Live control down the right edge, and the close
 * button at the top. Nothing here darkens the picture: no scrim, text kept legible with a shadow.
 * The wrapper lets taps through to the media; only the controls themselves take them.
 */
export function FeedChrome({
  entry,
  titleId,
  folder,
  live,
  onToggleFavorite,
  onFeedChange,
  onClose,
}: {
  entry: ObsEntry;
  titleId: string;
  /** The folder line: its name, and what tapping it does. Null shows none. */
  folder: { label: string; onOpen: () => void } | null;
  /** The Live Photo control, when the open photo has a clip. */
  live: ReactNode;
  onToggleFavorite?: (entry: ObsEntry) => void;
  onFeedChange?: (on: boolean) => void;
  onClose: () => void;
}) {
  return (
    <div data-ob-feed-overlay className="pointer-events-none absolute inset-0 z-10">
      <div className="absolute right-3 top-0 pt-safe-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close viewer"
          className="touch-target pointer-events-auto text-white/70 drop-shadow-md transition-colors hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-6 w-6" />
        </button>
      </div>
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 px-4",
          // A video's own control bar sits at the bottom of the screen: stay above it.
          entry.kind === "video" ? "pb-safe-16" : "pb-safe-3",
        )}
      >
        <div className="min-w-0 text-white drop-shadow-md">
          <p id={titleId} className="truncate text-base font-semibold" title={entry.relPath}>
            {entry.name}
          </p>
          {folder && (
            <button
              type="button"
              data-ob-folder
              onClick={folder.onOpen}
              className="pointer-events-auto max-w-full truncate text-sm text-white/80 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              {folder.label}
            </button>
          )}
        </div>
        <div className="pointer-events-auto flex shrink-0 flex-col items-center gap-3 drop-shadow-md">
          {live}
          {onToggleFavorite && (
            <FavoriteStar
              favorite={entry.favorite}
              label={entry.name}
              onToggle={() => onToggleFavorite(entry)}
              className="text-white"
            />
          )}
          {onFeedChange && <FeedToggle on onToggle={() => onFeedChange(false)} />}
        </div>
      </div>
    </div>
  );
}
