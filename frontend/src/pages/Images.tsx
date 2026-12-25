import { useMemo, useState } from "react";
import { Images as ImagesIcon } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { PageTitle } from "@/components/PageTitle";
import { SectionHeader } from "@/components/SectionHeader";
import { DeleteSelectionBar } from "@/components/files/DeleteSelectionBar";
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
import { useListSelection } from "@/hooks/useSelection";
import { useShellSort } from "@/hooks/useSort";
import { sortByValue } from "@/lib/fileRows";
import { IMAGE_SORTS } from "@/lib/fileSort";
import { sumSizeOf } from "@/lib/format";
import { imageFields } from "@/lib/imageFields";
import { imageSortValue } from "@/lib/imageRows";
import type { ImageFile } from "@/types/image";

export function Images() {
  const sort = useShellSort(IMAGE_SORTS);
  const { sortKey, sortDir } = sort;
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(180);
  const [search, setSearch] = useState("");
  const [viewing, setViewing] = useState<ImageFile | null>(null);
  const [scroller, pageRef] = useScrollParent();
  const { shell, view, matching, libraryId, builder, error, scanBar } = useImageBrowse(
    "image-files",
    search,
  );
  useLiveCatalogue("image", libraryId);
  const folderOps = useFolderOps(shell.current);
  const items = useMemo(
    () => sortByValue(matching ?? [], (f) => imageSortValue(f, sortKey), sortDir),
    [matching, sortKey, sortDir],
  );

  const {
    selected: picked,
    toggle,
    selectAll,
    selectNone,
    orderedIds,
    marqueeProps,
  } = useListSelection(items);

  const { deleting, deleteFiles } = useDeleteImageFiles(items);

  const body = (
    <ShellBody
      shell={shell}
      scroller={scroller}
      icon={ImagesIcon}
      layout={{ mode: viewMode, onMode: setViewMode, size: gridSize, onSize: setGridSize }}
      sort={sort.control}
      search={search}
      onSearch={setSearch}
      registry={imageFields}
      builder={builder}
      error={error}
      folderActions={folderOps}
    >
      {scanBar && <ScanMissingBar {...scanBar} />}
      {!view || !matching ? (
        <GridSkeleton />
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
              selected={picked}
              onToggle={toggle}
              onOpen={setViewing}
              onDelete={(f) => void deleteFiles(new Set([f.id]))}
              marquee={marqueeProps}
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

      <DeleteSelectionBar
        count={picked.size}
        total={items.length}
        bytes={sumSizeOf(items, picked)}
        deleting={deleting}
        onSelectAll={() => selectAll(orderedIds)}
        onDelete={() => void deleteFiles(picked)}
        onClear={selectNone}
      />

      {viewing && <ImageViewerModal img={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
