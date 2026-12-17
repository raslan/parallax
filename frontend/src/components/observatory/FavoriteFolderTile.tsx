import type { CSSProperties } from "react";
import { coverStyle, entryAspect, thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import { cn } from "@/lib/utils";
import { Thumb } from "./Thumb";
import type { ObsEntry } from "@/types/observatory";

/** How one to four thumbnails share the collage, so no cell is left to fill with another file. */
const COLLAGE = [
  { grid: "grid-cols-1 grid-rows-1", first: "" },
  { grid: "grid-cols-2 grid-rows-1", first: "" },
  { grid: "grid-cols-2 grid-rows-2", first: "row-span-2" },
  { grid: "grid-cols-2 grid-rows-2", first: "" },
];

/** A folder that holds favorites: a collage of the first four of them, its name and how many. */
export function FavoriteFolderTile({
  label,
  rootId,
  entries,
  color = null,
  index = 0,
  onOpen,
}: {
  label: string;
  rootId: number;
  /** The folder's cover colour (`#rrggbb`), null when unknown: the glow keeps the accent. */
  color?: string | null;
  entries: ObsEntry[];
  /** Position in the grid: drives the short, capped enter stagger. */
  index?: number;
  onOpen: () => void;
}) {
  const shown = entries.slice(0, 4);
  const layout = COLLAGE[Math.max(shown.length, 1) - 1]!;
  const style = { "--stagger": Math.min(index, 4) } as CSSProperties;
  return (
    <button
      type="button"
      onClick={onOpen}
      style={style}
      className="group flex w-full animate-ob-rise stagger flex-col gap-2 rounded-(--ob-radius-card) p-1 text-left ob-lift focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        data-ob-collage
        style={coverStyle(color)}
        className={cn(
          "grid aspect-4/3 min-h-0 w-full gap-0.5 overflow-hidden rounded-(--ob-radius-card) group-hover:ob-glow-cover-sm group-focus-visible:ob-glow-cover-sm",
          layout.grid,
        )}
      >
        {shown.map((e, i) => (
          <span
            key={e.relPath}
            aria-hidden
            style={{ background: tintFor(e.relPath) }}
            className={cn("relative overflow-hidden", i === 0 && layout.first)}
          >
            {!e.missing && (
              <Thumb
                src={thumbnailUrl(e.relPath, 240, rootId)}
                aspect={entryAspect(e)}
                // Out of flow, so the picture's own size never stretches the collage.
                className="absolute inset-0 size-full object-cover"
              />
            )}
          </span>
        ))}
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
