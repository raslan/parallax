import { useCallback, useMemo, useState } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router";
import { FolderOpen } from "lucide-react";
import { ChooseFolderState } from "@/components/observatory/ChooseFolderState";
import { ScanStatus } from "@/components/observatory/ScanStatus";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { EntryTile } from "@/components/observatory/EntryTile";
import { FilterSheet } from "@/components/observatory/FilterSheet";
import { JustifiedRows } from "@/components/observatory/JustifiedRows";
import { ObservatoryControls } from "@/components/observatory/ObservatoryControls";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewerModal } from "@/components/observatory/ViewerModal";
import { GRID_SIZES } from "@/lib/observatoryGrid";
import { libraryFields } from "@/lib/observatoryFields";
import { entryAspect } from "@/lib/observatoryMedia";
import { folderHref, observatoryHref } from "@/lib/observatoryRoutes";
import { useAllFilesView } from "@/hooks/observatory/useAllFilesView";
import { useCurrentRoot } from "@/hooks/observatory/useCurrentRoot";
import { useGridSize } from "@/hooks/observatory/useGridSize";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useSetFavorite } from "@/hooks/observatory/useSetFavorite";
import { useViewer } from "@/hooks/observatory/useViewer";
import type { ObsAllEntry, ObsEntry } from "@/types/observatory";

const SHELL = "mx-auto max-w-[1536px] space-y-5 px-4 py-6";

function LoadingState() {
  return (
    <div role="status" aria-label="Loading" className={SHELL}>
      <Skeleton className="h-16 w-80" />
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-64" />
    </div>
  );
}

const toRows = (list: ObsAllEntry[]) =>
  list.map((entry) => ({ id: entry.relPath, aspect: entryAspect(entry), entry }));

/**
 * The Observatory landing page: every photo and video in the current library in one grid, with
 * each tile naming the folder it sits in. An old folder link (`?path=`) goes to the Folders page,
 * every param kept; the open entry lives in `?open=` as it does there.
 */
export function Library() {
  const { search } = useLocation();
  const [params] = useSearchParams();
  if (params.get("path") !== null) {
    return <Navigate to={`${observatoryHref(null, "folders")}${search}`} replace />;
  }
  return <AllFiles />;
}

function AllFiles() {
  const v = useAllFilesView();
  const { root, rootId, isLoading, error, refetch } = useCurrentRoot();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const desktop = useIsDesktop();
  const [gridSize, setGridSize] = useGridSize();
  const grid = GRID_SIZES[gridSize];
  const navigate = useNavigate();

  const { mutate: mutateFavorite } = useSetFavorite();
  const toggleFavorite = useCallback(
    (e: ObsEntry) => mutateFavorite({ relPath: e.relPath, on: !e.favorite }),
    [mutateFavorite],
  );

  const rows = useMemo(() => toRows(v.entries), [v.entries]);
  // What the viewer steps through, in display order; missing files are never openable.
  const viewable = useMemo(() => v.entries.filter((e) => !e.missing), [v.entries]);
  const viewer = useViewer(viewable);

  if (isLoading) return <LoadingState />;
  if (error) {
    return (
      <div className={SHELL}>
        <QueryError error={error} onRetry={refetch} />
      </div>
    );
  }
  if (rootId === null) {
    return (
      <div className={SHELL}>
        <ChooseFolderState what="photos and videos" />
      </div>
    );
  }
  if (v.all.isPending) return <LoadingState />;
  if (v.all.isError) {
    return (
      <div className={SHELL}>
        <QueryError
          title="Couldn't load this library"
          error={v.all.error}
          onRetry={() => v.all.refetch()}
        />
      </div>
    );
  }

  return (
    <div className={SHELL}>
      {root && <ScanStatus root={root} />}
      <ObservatoryControls
        browse={v.browse}
        onBrowse={v.setBrowse}
        kind={v.kind}
        onKind={v.setKind}
        search={v.search}
        onSearch={v.setSearch}
        sort={v.sort}
        onSort={v.setSort}
        sortDir={v.sortDir}
        onSortDir={v.toggleSortDir}
        filterCount={v.builder.clauses.length}
        onOpenFilters={() => setFiltersOpen(true)}
        gridSize={gridSize}
        onGridSize={setGridSize}
        showSort={(v.all.data?.length ?? 0) > 0}
      />
      <FilterSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        phone={!desktop}
        registry={libraryFields}
        clauses={v.builder.clauses}
        fieldsByKey={v.builder.fieldsByKey}
        onAdd={v.builder.addClause}
        onRemove={v.builder.removeClause}
        onUpdate={v.builder.updateClause}
        onClear={() => v.builder.clauses.forEach((c) => v.builder.removeClause(c.id))}
      />

      {rows.length > 0 ? (
        <JustifiedRows
          items={rows}
          rowHeight={grid.rowHeight}
          minHeight={grid.minHeight}
          gap={8}
          renderItem={(item, _size, index) => (
            <EntryTile
              entry={item.entry}
              rootId={rootId}
              onOpen={viewer.open}
              enterIndex={index}
              onToggleFavorite={toggleFavorite}
              folder={{
                label: item.entry.folderName,
                onOpen: () => navigate(folderHref(item.entry.folder, rootId)),
              }}
            />
          )}
        />
      ) : v.browse === "favorites" && !(v.all.data?.some((e) => e.favorite) ?? false) ? (
        // No favorites at all (not even hidden by the kind or a filter): say so rather than "matches".
        <EmptyState size="sm" icon={FolderOpen} title="No favorites here yet" />
      ) : v.filtering ? (
        <EmptyState
          size="sm"
          icon={FolderOpen}
          title="Nothing matches"
          description="Try a different name or kind, or clear the filters."
        />
      ) : (
        <EmptyState size="sm" icon={FolderOpen} title="No photos or videos here" />
      )}
      {viewer.index !== null && (
        <ViewerModal
          entries={viewable}
          index={viewer.index}
          onIndexChange={(i) => viewer.step(i - (viewer.index ?? i))}
          onClose={viewer.close}
          rootId={rootId}
          onToggleFavorite={toggleFavorite}
        />
      )}
    </div>
  );
}
