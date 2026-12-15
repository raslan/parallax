import { useMemo, useState } from "react";
import { Images as ImagesIcon, Loader2, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { PageTitle } from "@/components/PageTitle";
import { SectionHeader } from "@/components/SectionHeader";
import { SelectionBar } from "@/components/SelectionBar";
import { GridSkeleton } from "@/components/Skeletons";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";
import { ShellBody } from "@/components/browse/ShellBody";
import { ImageFileBrowser } from "@/components/images/ImageFileBrowser";
import { Button } from "@/components/ui/button";
import { useGridSize } from "@/hooks/useGridSize";
import { useImageBrowse } from "@/hooks/useImageBrowse";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useDeleteImageFiles } from "@/hooks/useDeleteImageFiles";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useDropHiddenPicks, useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { sumSizeOf } from "@/lib/format";
import { imageFields } from "@/lib/imageFields";
import { IMAGE_SORT_OPTIONS, sortImageFiles, type ImageSortKey } from "@/lib/imageRows";
import type { ImageFile } from "@/types/image";

export function Images() {
  const [sortBy, setSortBy] = useState<ImageSortKey>("filename");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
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
  const items = useMemo(
    () => sortImageFiles(matching ?? [], sortBy, sortDir),
    [matching, sortBy, sortDir],
  );

  const {
    selected: picked,
    setSelected,
    toggle,
    selectAll,
    selectNone,
    setOrder,
    marqueeProps,
  } = useSelection();
  const orderedIds = useMemo(() => items.map((f) => f.id), [items]);
  useSelectionOrder(setOrder, orderedIds);
  useDropHiddenPicks(setSelected, orderedIds);

  const { deleting, deleteFiles } = useDeleteImageFiles(items);

  const body = (
    <ShellBody
      shell={shell}
      scroller={scroller}
      icon={ImagesIcon}
      layout={{ mode: viewMode, onMode: setViewMode, size: gridSize, onSize: setGridSize }}
      sort={{
        options: IMAGE_SORT_OPTIONS,
        key: sortBy,
        onKey: setSortBy,
        dir: sortDir,
        onDir: () => setSortDir((d) => (d === "asc" ? "desc" : "asc")),
      }}
      search={search}
      onSearch={setSearch}
      registry={imageFields}
      builder={builder}
      error={error}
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
        <p className="text-sm text-muted-foreground mt-1">
          Browse and manage images across all libraries.
        </p>
      </div>

      {body}

      <SelectionBar count={picked.size} bytes={sumSizeOf(items, picked)} onClear={selectNone}>
        <Button
          variant="outline"
          size="sm"
          disabled={deleting || picked.size === items.length}
          onClick={() => selectAll(orderedIds)}
        >
          Select all
        </Button>
        <Button
          variant="destructive"
          size="sm"
          disabled={deleting}
          onClick={() => void deleteFiles(picked)}
        >
          {deleting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
              Deleting…
            </>
          ) : (
            <>
              <Trash2 className="h-3.5 w-3.5 mr-2" />
              Delete
            </>
          )}
        </Button>
      </SelectionBar>

      {viewing && <ImageViewerModal img={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
