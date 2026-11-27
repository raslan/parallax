import type { CSSProperties } from "react";
import { countParts } from "@/lib/observatoryCounts";
import { thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import type { ObsFolder } from "@/types/observatory";
import { Thumb } from "./Thumb";

/**
 * A subfolder to step into: a 4:3 tile that is wholly its newest file's thumbnail, with the name
 * and what is directly inside over a dark scrim. The image is the folder's `cover`, which the
 * server picks (the user's choice, else the newest file inside). It fills its cell of the wrapping grid, so it never forces
 * the page to scroll sideways.
 */
export function FolderCard({
  folder,
  rootId,
  index = 0,
  onOpen,
}: {
  folder: ObsFolder;
  /** The library the folder is in (its thumbnail is read from there). */
  rootId: number;
  /** Position in the grid: drives the short, capped enter stagger. */
  index?: number;
  onOpen: (relPath: string) => void;
}) {
  const parts = countParts(folder.counts);
  const name = folder.alias ?? folder.name;
  const imagePath = folder.cover;
  const src = imagePath ? thumbnailUrl(imagePath, 480, rootId) : null;
  // The tint only stands in for a missing thumbnail. The shared `stagger` utility (index.css)
  // spaces the enter delay; four steps at most, so a long list never waits on a late card.
  const style = {
    background: tintFor(imagePath ?? folder.relPath),
    "--stagger": Math.min(index, 4),
  } as CSSProperties;
  return (
    <button
      type="button"
      onClick={() => onOpen(folder.relPath)}
      style={style}
      className="group relative block aspect-4/3 w-full animate-ob-rise stagger overflow-hidden rounded-(--ob-radius-card) text-left ob-lift focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      {src && <Thumb src={src} aspect={4 / 3} />}
      <span
        aria-hidden
        className="absolute inset-0 bg-black/20"
        style={{ backgroundImage: "var(--ob-scrim)" }}
      />
      <span className="absolute inset-x-0 bottom-0 min-w-0 p-3 text-white">
        <span className="block truncate text-sm font-medium" title={name}>
          {name}
        </span>
        {parts.length > 0 && (
          <span className="block truncate text-2xs text-white/80">{parts.join(", ")}</span>
        )}
      </span>
    </button>
  );
}
