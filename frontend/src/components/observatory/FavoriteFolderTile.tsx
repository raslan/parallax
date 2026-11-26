import type { CSSProperties } from "react";
import { coverStyle, entryAspect, thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import { Thumb } from "./Thumb";
import type { ObsEntry } from "@/types/observatory";

/**
 * A folder that holds favorites: a 2x2 collage of the first four, its name and how many. The
 * folder's own latest file (or picked cover) fills a cell whose favorite is missing.
 */
export function FavoriteFolderTile({
  label,
  entries,
  image = null,
  color = null,
  index = 0,
  onOpen,
}: {
  label: string;
  /** The folder's cover colour (`#rrggbb`), null when unknown: the glow keeps the accent. */
  color?: string | null;
  /** The folder's own latest file or picked cover: a fallback thumbnail, and the tint source. */
  image?: string | null;
  /** All of the folder's favorites; the first four fill the collage. */
  entries: ObsEntry[];
  /** Position in the grid: drives the short, capped enter stagger. */
  index?: number;
  onOpen: () => void;
}) {
  const shown = entries.slice(0, 4);
  const fallback = image ? thumbnailUrl(image, 240) : null;
  const style = { "--stagger": Math.min(index, 4) } as CSSProperties;
  return (
    <button
      type="button"
      onClick={onOpen}
      style={style}
      className="group flex animate-ob-rise stagger flex-col gap-2 rounded-(--ob-radius-card) p-1 text-left hover:animate-ob-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        data-ob-collage
        style={coverStyle(color)}
        className="grid aspect-4/3 w-full grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-(--ob-radius-card) group-hover:ob-glow-cover-sm group-focus-visible:ob-glow-cover-sm"
      >
        {Array.from({ length: 4 }, (_, i) => {
          const e = shown[i];
          const own = e && !e.missing ? thumbnailUrl(e.relPath, 240) : null;
          const src = own ?? fallback;
          const key = e?.relPath ?? image ?? `empty-${i}`;
          return (
            <span
              key={key}
              aria-hidden
              style={{ background: e ? tintFor(e.relPath) : "var(--px-bg-surface)" }}
              className="overflow-hidden"
            >
              {src && <Thumb src={src} aspect={e ? entryAspect(e) : 1} />}
            </span>
          );
        })}
      </span>
      <span className="min-w-0 px-1">
        <span className="block truncate text-sm text-muted-foreground" title={label}>
          {label}
        </span>
        <span className="block text-xs text-muted-foreground">
          {entries.length} {entries.length === 1 ? "favorite" : "favorites"}
        </span>
      </span>
    </button>
  );
}
