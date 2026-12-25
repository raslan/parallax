import { ViewFilterSheet } from "@/components/browse/ViewFilterSheet";
import { ToolbarSearch, type ViewMode } from "@/components/DataToolbar";
import { TagColumnsMenu } from "@/components/organize/TagColumnsMenu";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import type { useOrganizeFilters } from "@/hooks/useOrganizeFilters";
import type { useSort } from "@/hooks/useSort";
import type { organizeFields } from "@/lib/organizeSearch";
import type { FileSortKey, FolderSortKey } from "@/lib/organizeSort";
import type { TagColumnId } from "@/lib/organizeTags";

interface SortControl<K extends string> {
  options: { value: K; label: string }[];
  state: Pick<ReturnType<typeof useSort<K>>, "sortKey" | "sortDir" | "toggleSort">;
}

// `toggleSort` starts a newly picked key in its own direction and flips the current one.
const forSheet = <K extends string>({ options, state }: SortControl<K>) => ({
  options,
  key: state.sortKey,
  onKey: state.toggleSort,
  dir: state.sortDir,
  onDir: () => state.toggleSort(state.sortKey),
});

/**
 * Organize's and Audio Controls' control strip, stuck to the top of the page scroll: the name box
 * (in the sheet on a phone), the tag columns and View & Filter. A sort is omitted while there is
 * nothing to sort (no subfolders / no files).
 */
export function OrganizeControls({
  viewMode,
  onViewMode,
  size,
  onSize,
  folderSort,
  fileSort,
  tagColumns,
  filters,
  registry,
}: {
  viewMode: ViewMode;
  onViewMode: (v: ViewMode) => void;
  size: number;
  onSize: (v: number) => void;
  folderSort?: SortControl<FolderSortKey>;
  fileSort?: SortControl<FileSortKey>;
  /** The list view's tag columns; the menu shows in list view only. */
  tagColumns?: { selected: TagColumnId[]; onChange: (cols: TagColumnId[]) => void };
  filters: Pick<
    ReturnType<typeof useOrganizeFilters>,
    | "search"
    | "setSearch"
    | "clauses"
    | "fieldsByKey"
    | "addClause"
    | "removeClause"
    | "updateClause"
  >;
  registry: typeof organizeFields;
}) {
  const desktop = useIsDesktop();
  return (
    <div className="sticky top-0 z-30 -mx-4 flex flex-wrap items-center justify-end gap-2 border-b bg-background/85 px-4 py-2 backdrop-blur-sm md:-mx-8 md:px-8">
      {viewMode === "list" && tagColumns && <TagColumnsMenu {...tagColumns} />}
      {desktop && (
        <ToolbarSearch
          value={filters.search}
          onChange={filters.setSearch}
          placeholder="Filter by name…"
          className="w-56"
        />
      )}
      <ViewFilterSheet
        layout={{ mode: viewMode, onMode: onViewMode, size, onSize }}
        folderSort={folderSort && forSheet(folderSort)}
        sort={fileSort && forSheet(fileSort)}
        search={filters.search}
        onSearch={filters.setSearch}
        registry={registry}
        builder={filters}
      />
    </div>
  );
}
