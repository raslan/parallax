import { ChevronRight, Folder } from "lucide-react";
import { countParts } from "@/lib/observatoryCounts";
import type { ObsFolder } from "@/types/observatory";

/** A subfolder in the Audio list: its name and what is directly inside. */
export function AudioFolderRow({
  folder,
  onOpen,
  detail,
}: {
  folder: ObsFolder;
  onOpen: (relPath: string) => void;
  /** Replaces the counts, e.g. "3 favorites". */
  detail?: string;
}) {
  const parts = countParts(folder.counts, { media: false, audio: "file" });
  return (
    <button
      type="button"
      onClick={() => onOpen(folder.relPath)}
      className="flex h-14 w-full animate-ob-rise items-center gap-4 rounded-xl px-3 text-left transition-colors hover:bg-foreground/5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-sm">{folder.alias ?? folder.name}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{detail ?? parts.join(", ")}</span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" aria-hidden />
    </button>
  );
}
