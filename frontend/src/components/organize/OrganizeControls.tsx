import type { CardKind } from "@/lib/fileCard";
import { ViewFilterSheet } from "@/components/browse/ViewFilterSheet";
import { ToolbarSearch, type ViewMode } from "@/components/DataToolbar";
import { TagColumnsMenu } from "@/components/organize/TagColumnsMenu";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import type { useOrganizeFilters } from "@/hooks/useOrganizeFilters";
import { sheetSort, type useSort } from "@/hooks/useSort";
import type { organizeFields } from "@/lib/organizeSearch";
import type { FileSortKey, FolderSortKey } from "@/lib/organizeSort";
import type { TagColumnId } from "@/lib/organizeTags";

interface SortControl<K extends string> {
  options: { value: K; label: string }[];
  state: Pick<ReturnType<typeof useSort<K>>, "sortKey" | "sortDir" | "toggleSort">;
}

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
  cardKind,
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
  cardKind: CardKind;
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
    <div className="sticky top-0 z-30 -mx-4 flex flex-wrap items-center gap-2 border-b bg-background/85 px-4 py-2 backdrop-blur-sm md:-mx-8 md:px-8">
      <ViewFilterSheet
        layout={{ mode: viewMode, onMode: onViewMode, size, onSize }}
        cardKind={cardKind}
        folderSort={folderSort && sheetSort(folderSort.options, folderSort.state)}
        sort={fileSort && sheetSort(fileSort.options, fileSort.state)}
        search={filters.search}
        onSearch={filters.setSearch}
        registry={registry}
        builder={filters}
      />
      {desktop && (
        <ToolbarSearch
          value={filters.search}
          onChange={filters.setSearch}
          placeholder="Filter by name…"
          className="w-56"
        />
      )}
      {viewMode === "list" && tagColumns && (
        <div className="ml-auto">
          <TagColumnsMenu {...tagColumns} />
        </div>
      )}
    </div>
  );
}
