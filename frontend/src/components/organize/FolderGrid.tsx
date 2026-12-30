import { useState, type ReactNode } from "react";
import type { To } from "react-router";
import { ChevronDown } from "lucide-react";
import { AllFoldersSheet } from "@/components/browse/AllFoldersSheet";
import { SectionHeader } from "@/components/SectionHeader";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { FOLDER_CARD_HEIGHT, FolderCard, type ShareBy } from "@/components/organize/FolderCard";
import { useGridColumns } from "@/hooks/useGridColumns";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { cn } from "@/lib/utils";
import type { Counts, FolderNodeInfo } from "@/types/organize";

export type FolderCollapse = { showAll: boolean; onShowAll: (all: boolean) => void };

/**
 * The folder cards under their count. With `collapse`, a long grid keeps to one row (two on a
 * phone) and a button shows the rest: in place, or on a phone in a sheet with a search.
 */
export function FolderGrid({
  folders,
  parentTotal,
  shareBy,
  cardWidth,
  scrollElement,
  linkTo,
  onDelete,
  onRename,
  onMerge,
  leaving,
  redact,
  cover,
  collapse,
}: {
  folders: FolderNodeInfo[];
  parentTotal: Counts;
  shareBy: ShareBy;
  cardWidth: number;
  scrollElement: HTMLElement | null;
  linkTo: (path: string) => To;
  onDelete?: (folder: FolderNodeInfo) => void;
  onRename?: (folder: FolderNodeInfo) => void;
  onMerge?: (folder: FolderNodeInfo) => void;
  leaving?: ReadonlySet<string>;
  redact: boolean;
  cover?: (folder: FolderNodeInfo) => ReactNode;
  collapse?: FolderCollapse;
}) {
  const desktop = useIsDesktop();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [columns, ref] = useGridColumns(cardWidth);
  const room = columns === null ? folders.length : columns * (desktop ? 1 : 2);
  const folds = collapse !== undefined && folders.length > room;
  const showAll = desktop && collapse?.showAll === true;
  const cards = folds && !showAll ? folders.slice(0, room) : folders;
  const count = folders.length.toLocaleString();

  return (
    <div ref={ref} className="space-y-3">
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
      <VirtualizedGrid
        items={cards}
        getKey={(f) => f.path}
        mode="grid"
        itemHeight={FOLDER_CARD_HEIGHT}
        minColumnWidth={cardWidth}
        scrollElement={scrollElement}
        renderItem={(f, index) => (
          <FolderCard
            folder={f}
            parentTotal={parentTotal}
            shareBy={shareBy}
            layout="grid"
            index={index}
            leaving={leaving?.has(f.path)}
            to={linkTo(f.path)}
            onDelete={onDelete}
            onRename={onRename}
            onMerge={onMerge}
            redact={redact}
            cover={cover?.(f)}
          />
        )}
      />
      {folds && !desktop && (
        <AllFoldersSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          folders={folders}
          linkTo={linkTo}
        />
      )}
    </div>
  );
}
