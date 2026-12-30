import type { ReactNode } from "react";
import type { To } from "react-router";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { FOLDER_CARD_HEIGHT, FolderCard, type ShareBy } from "@/components/organize/FolderCard";
import { FoldedFolders, type FolderCollapse } from "@/components/organize/FoldedFolders";
import { useGridColumns } from "@/hooks/useGridColumns";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import type { Counts, FolderNodeInfo } from "@/types/organize";

/** The folder cards. With `collapse`, a long grid keeps to one row, or two on a phone. */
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
  const [columns, ref] = useGridColumns(cardWidth);
  const room = columns === null ? folders.length : columns * (desktop ? 1 : 2);

  return (
    <div ref={ref} className="space-y-3">
      <FoldedFolders folders={folders} room={room} collapse={collapse} linkTo={linkTo}>
        {(cards) => (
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
        )}
      </FoldedFolders>
    </div>
  );
}
