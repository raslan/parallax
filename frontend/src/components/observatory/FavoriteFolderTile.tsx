import { coverStyle, entryAspect, thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import { Thumb } from "./Thumb";
import type { ObsEntry } from "@/types/observatory";

/** A folder that holds favorites: a 2x2 collage of the first four, its name and how many. */
export function FavoriteFolderTile({
  label,
  entries,
  color = null,
  onOpen,
}: {
  label: string;
  /** The folder's cover colour (`#rrggbb`), null when unknown: the glow keeps the accent. */
  color?: string | null;
  /** All of the folder's favorites; the first four fill the collage. */
  entries: ObsEntry[];
  onOpen: () => void;
}) {
  const shown = entries.slice(0, 4);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex animate-ob-rise flex-col gap-2 rounded-(--ob-radius-card) p-1 text-left hover:animate-ob-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        data-ob-collage
        style={{ ...coverStyle(color), boxShadow: "var(--ob-glow-sm)" }}
        className="grid aspect-4/3 w-full grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-(--ob-radius-card)"
      >
        {Array.from({ length: 4 }, (_, i) => {
          const e = shown[i];
          const src = e && !e.missing ? thumbnailUrl(e.relPath, 240) : null;
          return (
            <span
              key={e?.relPath ?? `empty-${i}`}
              aria-hidden
              style={{ background: e ? tintFor(e.relPath) : "var(--px-bg-surface)" }}
              className="overflow-hidden"
            >
              {src && e && <Thumb src={src} aspect={entryAspect(e)} />}
            </span>
          );
        })}
      </span>
      <span className="px-1">
        <span className="block truncate text-sm">{label}</span>
        <span className="block text-xs text-muted-foreground">
          {entries.length} {entries.length === 1 ? "favorite" : "favorites"}
        </span>
      </span>
    </button>
  );
}
