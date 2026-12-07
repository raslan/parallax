import type { ReactNode } from "react";
import { X } from "lucide-react";
import { FavoriteStar } from "@/components/observatory/FavoriteStar";
import { FeedToggle } from "@/components/observatory/FeedToggle";
import { Filmstrip } from "@/components/observatory/Filmstrip";
import { TapHint } from "@/components/TapHint";
import type { ObsEntry } from "@/types/observatory";

/** The regular viewer's title bar: the file's name, then Live, the star, the Feed toggle and X. */
export function ViewerTitleBar({
  entry,
  titleId,
  live,
  onToggleFavorite,
  onFeedChange,
  onClose,
}: {
  entry: ObsEntry;
  titleId: string;
  /** The Live Photo control, when the open photo has a clip. */
  live: ReactNode;
  onToggleFavorite?: (entry: ObsEntry) => void;
  onFeedChange?: (on: boolean) => void;
  onClose: () => void;
}) {
  return (
    <div
      data-ob-overlay
      className="flex shrink-0 items-center justify-between gap-4 px-4 pb-3 pt-safe-3"
    >
      {/* The tiles and the filmstrip open or select on a tap, so the full name is read here. */}
      <TapHint content={entry.relPath}>
        <p id={titleId} className="truncate text-sm font-medium text-white" title={entry.relPath}>
          {entry.name}
        </p>
      </TapHint>
      <div className="flex shrink-0 items-center gap-3">
        {live}
        {onToggleFavorite && (
          <FavoriteStar
            favorite={entry.favorite}
            label={entry.name}
            onToggle={() => onToggleFavorite(entry)}
            className="text-white"
          />
        )}
        {onFeedChange && <FeedToggle on={false} onToggle={() => onFeedChange(true)} />}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close viewer"
          className="touch-target text-white/70 transition-colors hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

/** The regular viewer's foot: the position and the filmstrip. */
export function ViewerFooter({
  entries,
  index,
  rootId,
  onSelect,
}: {
  entries: ObsEntry[];
  index: number;
  rootId: number;
  onSelect: (index: number) => void;
}) {
  return (
    <div data-ob-overlay className="shrink-0 pb-safe-0">
      <p className="text-center text-xs text-white/70">
        {index + 1} of {entries.length}
      </p>
      <Filmstrip entries={entries} index={index} rootId={rootId} onSelect={onSelect} />
    </div>
  );
}
