import { useMemo, useState } from "react";
import { Film, Loader2, Trash2 } from "lucide-react";
import { ToolbarSearch } from "@/components/DataToolbar";
import { EmptyState } from "@/components/EmptyState";
import { PageTitle } from "@/components/PageTitle";
import { QueryError } from "@/components/QueryError";
import { SectionHeader } from "@/components/SectionHeader";
import { SelectionBar } from "@/components/SelectionBar";
import { GridSkeleton } from "@/components/Skeletons";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { LibraryBrowse } from "@/components/browse/LibraryBrowse";
import { LibraryCards } from "@/components/browse/LibraryCards";
import { VideoFileBrowser } from "@/components/files/VideoFileBrowser";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";
import { ViewFilterSheet } from "@/components/browse/ViewFilterSheet";
import { Button } from "@/components/ui/button";
import { useDeleteVideoFiles } from "@/hooks/useDeleteVideoFiles";
import { useGridSize } from "@/hooks/useGridSize";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { useSort } from "@/hooks/useSort";
import { useScanMissing } from "@/hooks/useScanMissing";
import { useVideoFiles } from "@/hooks/useVideoFiles";
import { api } from "@/lib/api";
import { countUnmeasured, scopeLabel } from "@/lib/unmeasured";
import { sumSizeOf } from "@/lib/format";
import type { FolderSortKey } from "@/lib/organizeSort";
import { videoFields } from "@/lib/videoFields";
import { VIDEO_SORT_OPTIONS, type VideoItem, type VideoSortKey } from "@/lib/videoRows";

export function Files() {
  const [sortBy, setSortBy] = useState<VideoSortKey>("filename");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(180);
  const [search, setSearch] = useState("");
  const [playing, setPlaying] = useState<VideoItem | null>(null);
  const [scroller, pageRef] = useScrollParent();
  const folderSort = useSort<FolderSortKey>("name");

  const desktop = useIsDesktop();
  const builder = useQueryBuilder(videoFields);
  const { foldersQ, folders, cards, current, browse, view, items, videoLibraryId } = useVideoFiles(
    search,
    sortBy,
    sortDir,
    builder.evaluate,
  );

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("video", videoLibraryId);

  const { selected, toggle, selectAll, selectNone, setOrder, marqueeProps } = useSelection();
  const orderedIds = useMemo(() => items.map((f) => f.id), [items]);
  useSelectionOrder(setOrder, orderedIds);
  // Only what is on screen counts as picked: a scope or search change drops the rest from view.
  const picked = useMemo(
    () => new Set(orderedIds.filter((id) => selected.has(id))),
    [orderedIds, selected],
  );

  const { deleting, deletePicked } = useDeleteVideoFiles(items, picked, selectNone);
  const scanMissing = useScanMissing(current?.libraries, browse.folder, browse.scope);

  const linkTo = (path: string | null) => {
    const next = new URLSearchParams();
    if (path !== null && browse.library !== null) next.set("lib", String(browse.library));
    if (path) next.set("path", path);
    return { search: next.toString() ? `?${next}` : "" };
  };

  const query = browse.catalogue;
  let body;
  if (foldersQ.isLoading) {
    body = <GridSkeleton />;
  } else if (foldersQ.error) {
    body = <QueryError error={foldersQ.error} onRetry={() => void foldersQ.refetch()} />;
  } else if (!folders || folders.length === 0) {
    body = (
      <EmptyState
        icon={Film}
        title="No files found"
        description="Add a library and run a scan to populate this view."
      />
    );
  } else if (browse.library === null) {
    body = <LibraryCards libraries={cards} linkTo={(id) => ({ search: `?lib=${id}` })} />;
  } else if (query.error) {
    body = <QueryError error={query.error} onRetry={() => void query.refetch()} />;
  } else {
    body = (
      <LibraryBrowse
        libraryName={current?.name ?? ""}
        hasLibraryList={folders.length > 1}
        folder={browse.folder}
        scope={browse.scope}
        onScope={browse.setScope}
        view={view}
        linkTo={linkTo}
        viewMode={viewMode}
        cardSize={gridSize}
        scrollElement={scroller}
        sortKey={folderSort.sortKey}
        sortDir={folderSort.sortDir}
        onSort={folderSort.toggleSort}
        actions={
          <div className="flex items-center gap-2">
            {desktop && (
              <ToolbarSearch
                value={search}
                onChange={setSearch}
                placeholder="Filter by name…"
                className="w-56"
              />
            )}
            <ViewFilterSheet
              viewMode={viewMode}
              onViewMode={setViewMode}
              cardSize={gridSize}
              onCardSize={setGridSize}
              sortOptions={VIDEO_SORT_OPTIONS}
              sortKey={sortBy}
              onSortKey={setSortBy}
              sortDir={sortDir}
              onSortDir={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
              search={search}
              onSearch={setSearch}
              registry={videoFields}
              builder={builder}
            />
          </div>
        }
      >
        {view && (
          <ScanMissingBar
            count={countUnmeasured(view.files, "phash")}
            what="a visual fingerprint"
            where={scopeLabel(browse.scope, browse.folder)}
            running={scanMissing.running}
            onScan={scanMissing.scan}
          />
        )}
        {!view ? (
          <GridSkeleton />
        ) : view.files.length > 0 && items.length === 0 ? (
          <EmptyState
            icon={Film}
            title="No files found"
            description="No files match your filters."
            size="sm"
          />
        ) : (
          items.length > 0 && (
            <div className="space-y-3">
              <SectionHeader>Files · {items.length.toLocaleString()}</SectionHeader>
              <VideoFileBrowser
                items={items}
                viewMode={viewMode}
                cardSize={gridSize}
                scrollElement={scroller}
                selected={picked}
                onToggle={toggle}
                onPlay={setPlaying}
                marquee={marqueeProps}
              />
            </div>
          )
        )}
      </LibraryBrowse>
    );
  }

  return (
    <div ref={pageRef} className="p-4 md:p-8 space-y-6">
      <div>
        <PageTitle>Files</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Browse and manage video files across all libraries.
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
          onClick={() => void deletePicked()}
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

      {playing && (
        <VideoPlayerModal
          file={playing}
          streamUrl={api.streamUrl(playing.id)}
          subtitleTracksUrl={api.subtitleTracksUrl(playing.id)}
          onClose={() => setPlaying(null)}
        />
      )}
    </div>
  );
}
