import { useState, type ReactNode } from "react";
import type { To } from "react-router";
import { ChevronDown } from "lucide-react";
import { AllFoldersSheet } from "@/components/browse/AllFoldersSheet";
import { SectionHeader } from "@/components/SectionHeader";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { cn } from "@/lib/utils";
import type { FolderNodeInfo } from "@/types/organize";

export type FolderCollapse = { showAll: boolean; onShowAll: (all: boolean) => void };

/**
 * Folders under their count. With `collapse`, only the first `room` show, and a button shows the
 * rest: in place, or on a phone in a sheet with a search.
 */
export function FoldedFolders({
  folders,
  room,
  collapse,
  linkTo,
  children,
}: {
  folders: FolderNodeInfo[];
  room: number;
  collapse?: FolderCollapse;
  linkTo: (path: string) => To;
  children: (shown: FolderNodeInfo[]) => ReactNode;
}) {
  const desktop = useIsDesktop();
  const [sheetOpen, setSheetOpen] = useState(false);
  const folds = collapse !== undefined && folders.length > room;
  const showAll = desktop && collapse?.showAll === true;
  const count = folders.length.toLocaleString();

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <SectionHeader>Folders · {count}</SectionHeader>
        {folds && (
          <button
            type="button"
            aria-expanded={desktop ? showAll : undefined}
            onClick={() => (desktop ? collapse.onShowAll(!showAll) : setSheetOpen(true))}
            className="touch-target flex items-center gap-1 rounded-sm text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            {showAll ? "Show fewer" : `Show all ${count}`}
            {desktop && (
              <ChevronDown
                aria-hidden
                className={cn("h-3.5 w-3.5 transition-transform", showAll && "rotate-180")}
              />
            )}
          </button>
        )}
      </div>
      {children(folds && !showAll ? folders.slice(0, room) : folders)}
      {folds && !desktop && (
        <AllFoldersSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          folders={folders}
          linkTo={linkTo}
        />
      )}
    </>
  );
}
