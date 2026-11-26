import { MoreHorizontal } from "lucide-react";
import { Link } from "react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { coverColor, thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import type { ObsBreadcrumb, ObsFolder } from "@/types/observatory";
import { Thumb } from "./Thumb";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The open folder: cover with a scrim, crumbs, title, counts and the way to its recordings. */
export function FolderHero({
  folder,
  breadcrumbs,
  coverPath,
  onNavigate,
  onRename,
  onChooseCover,
  onReset,
}: {
  folder: ObsFolder;
  /** Ancestors first; the last one is the folder itself and is not shown as a crumb. */
  breadcrumbs: ObsBreadcrumb[];
  /** relPath of the entry shown as the cover, null when the folder has nothing to show. */
  coverPath: string | null;
  onNavigate: (relPath: string) => void;
  /** Menu actions: a display name, the cover, and clearing both. None touches a file. */
  onRename: () => void;
  onChooseCover: () => void;
  onReset: () => void;
}) {
  const { video, image, audio, folders } = folder.counts;
  const counts = [
    folders ? plural(folders, "folder", "folders") : null,
    video ? plural(video, "video", "videos") : null,
    image ? plural(image, "photo", "photos") : null,
  ].filter(Boolean);
  const src = coverPath ? thumbnailUrl(coverPath, 960) : null;
  const cover = coverColor(folder.color);

  return (
    <section
      className="relative isolate overflow-hidden rounded-(--ob-radius-card)"
      data-cover={coverPath ?? undefined}
      style={{
        ...(cover ? ({ "--ob-cover": cover } as React.CSSProperties) : {}),
        background: tintFor(coverPath ?? folder.relPath),
        boxShadow: "var(--ob-glow)",
      }}
    >
      {src && (
        <Thumb
          src={src}
          lazy={false}
          aspect={16 / 9}
          className="absolute inset-0 -z-10 size-full object-cover"
        />
      )}
      <div className="absolute inset-0 -z-10" style={{ backgroundImage: "var(--ob-scrim)" }} />
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Folder options"
          className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-full bg-black/40 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onRename}>Rename</DropdownMenuItem>
          <DropdownMenuItem onSelect={onChooseCover}>Choose cover</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onReset}>Reset name and cover</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="flex min-h-48 flex-col justify-end gap-1 px-5 pb-5 pt-16 text-white">
        {breadcrumbs.length > 1 && (
          <nav aria-label="Breadcrumb" className="flex flex-wrap gap-x-1 text-xs opacity-80">
            {breadcrumbs.slice(0, -1).map((c) => (
              <span key={c.relPath} className="flex gap-1">
                <button
                  type="button"
                  className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onNavigate(c.relPath)}
                >
                  {c.name}
                </button>
                <span aria-hidden>/</span>
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-4xl font-light tracking-tight">{folder.alias ?? folder.name}</h1>
        <p className="text-xs opacity-70">
          {counts.join(", ")}
          {counts.length > 0 && audio > 0 && ". "}
          {audio > 0 && (
            <Link
              to={`/observatory/audio?path=${encodeURIComponent(folder.relPath)}`}
              className="underline"
            >
              {plural(audio, "recording", "recordings")} in Audio
            </Link>
          )}
        </p>
      </div>
    </section>
  );
}
