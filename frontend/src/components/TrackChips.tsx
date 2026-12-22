import { trackLanguage } from "@/lib/audioTracks";
import { cn } from "@/lib/utils";
import type { AudioTrackInfo } from "@/types/organize";

/** A file's audio tracks as one line of chips in file order, the default marked with a star.
 *  The line scrolls sideways, so a card or row keeps its fixed height. */
export function TrackChips({ tracks }: { tracks: AudioTrackInfo[] | null | undefined }) {
  return (
    <ul
      aria-label="Audio tracks"
      className="relative flex h-4 gap-1 overflow-x-auto [scrollbar-width:none]"
    >
      {tracks?.map((t, i) => (
        <li
          key={t.index ?? i}
          className={cn(
            "shrink-0 rounded-sm border px-1 font-mono text-3xs leading-3.5 whitespace-pre text-muted-foreground",
            t.default && "border-primary text-primary",
          )}
        >
          {trackLanguage(t.language).toUpperCase() || "Untagged"}
          {t.default && (
            <>
              <span aria-hidden> ★</span>
              <span className="sr-only"> (default)</span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
