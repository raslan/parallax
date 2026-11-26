import type { CSSProperties } from "react";
import { coverStyle, thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import type { ObsFolder } from "@/types/observatory";
import { Thumb } from "./Thumb";

/**
 * A subfolder to step into: its newest file as the thumbnail, its name and what is directly
 * inside. The user's own cover wins the image; otherwise the folder's latest file is shown. It
 * fills its cell of the wrapping grid, so it never forces the page to scroll sideways.
 */
export function FolderCard({
  folder,
  index = 0,
  onOpen,
}: {
  folder: ObsFolder;
  /** Position in the grid: drives the short, capped enter stagger. */
  index?: number;
  onOpen: (relPath: string) => void;
}) {
  const { video, image, audio, folders } = folder.counts;
  const parts = [
    folders ? `${folders} folders` : null,
    image ? `${image} photos` : null,
    video ? `${video} videos` : null,
    audio ? `${audio} ${audio === 1 ? "recording" : "recordings"}` : null,
  ].filter(Boolean);
  const name = folder.alias ?? folder.name;
  const imagePath = folder.coverPicked ? folder.cover : (folder.latest ?? folder.cover);
  const src = imagePath ? thumbnailUrl(imagePath, 480) : null;
  // The tint stands in for a missing thumbnail, so it belongs to the image area only; the name
  // and counts sit on the page surface like every other tile's label. The shared `stagger`
  // utility (index.css) spaces the delay; four steps at most, so a long folder list never waits
  // on a late card.
  const style = {
    ...coverStyle(folder.color),
    "--stagger": Math.min(index, 4),
  } as CSSProperties;
  return (
    <button
      type="button"
      onClick={() => onOpen(folder.relPath)}
      style={style}
      className="group flex animate-ob-rise stagger flex-col gap-2 rounded-(--ob-radius-card) p-1 text-left hover:animate-ob-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className="relative block aspect-12/5 w-full overflow-hidden rounded-(--ob-radius-card) group-hover:ob-glow-cover-inset group-focus-visible:ob-glow-cover-inset"
        style={{ background: tintFor(imagePath ?? folder.relPath) }}
      >
        {src && <Thumb src={src} aspect={12 / 5} />}
      </span>
      <span className="min-w-0 px-1">
        <span className="block truncate text-sm text-muted-foreground" title={name}>
          {name}
        </span>
        {parts.length > 0 && (
          <span className="block truncate text-2xs text-muted-foreground">{parts.join(", ")}</span>
        )}
      </span>
    </button>
  );
}
