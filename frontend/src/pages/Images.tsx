import { useMemo, useState } from "react";
import { Images as ImagesIcon } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { PageTitle } from "@/components/PageTitle";
import { SectionHeader } from "@/components/SectionHeader";
import { DeleteActionRow } from "@/components/files/DeleteActionRow";
import { GridSkeleton } from "@/components/Skeletons";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";
import { ShellBody } from "@/components/browse/ShellBody";
import { ImageFileBrowser } from "@/components/images/ImageFileBrowser";
import { useGridSize } from "@/hooks/useGridSize";
import { useFolderOps } from "@/hooks/useFolderOps";
import { useImageBrowse } from "@/hooks/useImageBrowse";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useDeleteImageFiles } from "@/hooks/useDeleteImageFiles";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useBusyIds } from "@/hooks/useBusyIds";
import { useUndoJobFile } from "@/hooks/useUndoJobFile";
import { useListSelection } from "@/hooks/useSelection";
import { useSelectMode } from "@/hooks/useSelectMode";
import { useShellSort } from "@/hooks/useSort";
import { sortByValue } from "@/lib/fileRows";
import { IMAGE_SORTS } from "@/lib/fileSort";
import { imageFields } from "@/lib/imageFields";
import { imageSortValue } from "@/lib/imageRows";
import type { ImageFile } from "@/types/image";

export function Images() {
  const sort = useShellSort("image", IMAGE_SORTS);
  const { sortKey, sortDir } = sort;
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(180);
  const [viewing, setViewing] = useState<ImageFile | null>(null);
  const [scroller, pageRef] = useScrollParent();
  const { shell, view, matching, libraryId, builder, error, search, setSearch, scanBar } =
    useImageBrowse();
  useLiveCatalogue("image", libraryId);
  const folderOps = useFolderOps(shell.current);
  const items = useMemo(
    () => sortByValue(matching ?? [], (f) => imageSortValue(f, sortKey), sortDir),
    [matching, sortKey, sortDir],
  );

  const selection = useListSelection(items);
  const busy = useBusyIds("image");
  const mode = useSelectMode(selection, { busy });
  const undo = useUndoJobFile("image");

  const { deleting, deleteFiles } = useDeleteImageFiles(items);

  const actions = (
    <DeleteActionRow
      noun="image"
      items={items}
      busy={busy}
      selection={selection}
      mode={mode}
      deleting={deleting}
      onDelete={deleteFiles}
      registry={imageFields}
    />
  );

  const body = (
    <ShellBody
      shell={shell}
      scroller={scroller}
      icon={ImagesIcon}
      layout={{ mode: viewMode, onMode: setViewMode, size: gridSize, onSize: setGridSize }}
      cardKind="image"
      sort={sort.control}
      search={search}
      onSearch={setSearch}
      registry={imageFields}
      builder={builder}
      error={error}
      folderActions={folderOps}
      actions={actions}
    >
      {scanBar && <ScanMissingBar {...scanBar} />}
      {!view || !matching ? (
        <GridSkeleton cardKind="image" />
      ) : view.files.length > 0 && items.length === 0 ? (
        <EmptyState
          icon={ImagesIcon}
          title="No files found"
          description="No files match your filters."
          size="sm"
        />
      ) : (
        items.length > 0 && (
          <div className="space-y-3">
            <SectionHeader>Files · {items.length.toLocaleString()}</SectionHeader>
            <ImageFileBrowser
              items={items}
              sort={sort}
              viewMode={viewMode}
              cardSize={gridSize}
              scrollElement={scroller}
              selected={selection.selected}
              selecting={mode.selecting}
              jobs={{ onUndo: undo }}
              onToggle={mode.toggle}
              onOpen={setViewing}
              onDelete={(f) => void deleteFiles(new Set([f.id]))}
              marquee={mode.marqueeProps}
            />
          </div>
        )
      )}
    </ShellBody>
  );

  return (
    <div ref={pageRef} className="p-4 md:p-8 space-y-6">
      <div>
        <PageTitle>Images</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">Browse, filter and tidy your images.</p>
      </div>

      {body}

      {viewing && <ImageViewerModal img={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
