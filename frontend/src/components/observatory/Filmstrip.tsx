import { useLayoutEffect, useRef } from "react";
import { Play } from "lucide-react";
import { entryAspect, thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import { Thumb } from "./Thumb";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";

/** Thumbs rendered either side of the current one; a 7,000-entry folder never mounts 7,000. */
const REACH = 12;

/** A windowed strip of thumbnails around the current entry. */
export function Filmstrip({
  entries,
  index,
  rootId,
  onSelect,
}: {
  entries: ObsEntry[];
  index: number;
  /** The library the entries are in (their thumbnails are read from there). */
  rootId: number;
  onSelect: (index: number) => void;
}) {
  const size = REACH * 2 + 1;
  const start = Math.max(0, Math.min(index - REACH, entries.length - size));
  const end = Math.min(entries.length, start + size);
  const shown = entries.slice(start, end);
  const strip = useRef<HTMLDivElement>(null);
  // A narrow screen shows only a few of the window: bring the current one into view.
  useLayoutEffect(() => {
    strip.current
      ?.querySelector("[aria-current]")
      ?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [index]);
  return (
    <div
      ref={strip}
      role="group"
      aria-label="Filmstrip"
      // Below lg, centred by auto margins: `justify-center` would put the first thumbs of an
      // overflowing strip where no scrolling reaches them.
      className="flex justify-center gap-1.5 overflow-hidden px-3 py-2 max-lg:justify-start max-lg:[&>:first-child]:ml-auto max-lg:[&>:last-child]:mr-auto"
    >
      {shown.map((e, i) => {
        const at = start + i;
        const src = e.missing ? null : thumbnailUrl(e.relPath, 240, rootId);
        return (
          <button
            key={e.relPath}
            type="button"
            data-testid="filmstrip-thumb"
            aria-label={e.name}
            aria-current={at === index || undefined}
            onClick={() => onSelect(at)}
            className={cn(
              "group flex w-16 shrink-0 flex-col gap-1 rounded-md text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
              at === index ? "opacity-100" : "opacity-80 hover:opacity-100",
            )}
          >
            <span
              style={{ background: tintFor(e.relPath) }}
              className={cn(
                "relative h-12 w-full overflow-hidden rounded-md",
                at === index && "ring-2 ring-(--px-accent)",
              )}
            >
              {src && <Thumb src={src} aspect={entryAspect(e)} />}
              {e.kind === "video" && (
                <Play className="absolute bottom-0.5 right-0.5 h-3 w-3 text-white" aria-hidden />
              )}
            </span>
            <span className="block w-full truncate text-3xs text-white/85" title={e.name}>
              {e.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}
