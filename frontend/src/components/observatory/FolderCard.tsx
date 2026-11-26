import { coverStyle, tintFor } from "@/lib/observatoryMedia";
import type { ObsFolder } from "@/types/observatory";

/** A subfolder to step into: tinted block, scrim, its name and what is directly inside. */
export function FolderCard({
  folder,
  onOpen,
}: {
  folder: ObsFolder;
  onOpen: (relPath: string) => void;
}) {
  const { video, image, folders } = folder.counts;
  const parts = [
    folders ? `${folders} folders` : null,
    image ? `${image} photos` : null,
    video ? `${video} videos` : null,
  ].filter(Boolean);
  return (
    <button
      type="button"
      onClick={() => onOpen(folder.relPath)}
      data-cover={folder.cover ?? undefined}
      style={{
        ...coverStyle(folder.color),
        background: tintFor(folder.cover ?? folder.relPath),
        boxShadow: "var(--ob-glow-sm)",
      }}
      className="relative h-24 w-52 shrink-0 animate-ob-rise overflow-hidden rounded-(--ob-radius-card) text-left hover:animate-ob-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        aria-hidden
        className="absolute inset-0"
        style={{ backgroundImage: "var(--ob-scrim)" }}
      />
      <span className="absolute inset-x-3 bottom-2 text-white">
        <span className="block truncate text-sm">{folder.alias ?? folder.name}</span>
        {parts.length > 0 && (
          <span className="block truncate text-[11px] opacity-70">{parts.join(", ")}</span>
        )}
      </span>
    </button>
  );
}
