import { SlidersHorizontal } from "lucide-react";
import { SortDirButton } from "@/components/SortDir";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { OB_CONTROL, OB_ICON_CONTROL } from "@/lib/observatoryControls";
import { GRID_SIZES, type GridSize } from "@/lib/observatoryGrid";
import { SORT_OPTIONS } from "@/lib/observatorySort";
import type {
  FavoritesLayout,
  LibraryBrowse,
  LibraryKind,
  ObsSort,
  ObsSortDir,
} from "@/types/observatory";
import { cn } from "@/lib/utils";
import { ObButton } from "./ObButton";
import { PillSwitch } from "./PillSwitch";
import { QuickSearch } from "./QuickSearch";

/**
 * The control row of Library and Audio: Browse/Favorites, kind (Library only: pass `kind`), the
 * quick name box, sort and the Filters trigger. The By folder / All layout is for the pages that
 * group favorites by folder; leave both out on a page whose favorites are one flat list.
 */
export function ObservatoryControls({
  browse,
  onBrowse,
  favoritesLayout,
  onFavoritesLayout,
  kind,
  onKind,
  search,
  onSearch,
  sort,
  sortDir,
  onSort,
  onSortDir,
  filterCount,
  onOpenFilters,
  gridSize,
  onGridSize,
  showSort = true,
}: {
  browse: LibraryBrowse;
  onBrowse: (v: LibraryBrowse) => void;
  /** The favorites layout switch; leave both out on a page that never groups favorites. */
  favoritesLayout?: FavoritesLayout;
  onFavoritesLayout?: (v: FavoritesLayout) => void;
  /** Library's All / Photos / Videos switch; leave both out on Audio. */
  kind?: LibraryKind;
  onKind?: (v: LibraryKind) => void;
  search: string;
  onSearch: (v: string) => void;
  sort: ObsSort;
  sortDir: ObsSortDir;
  onSort: (v: ObsSort) => void;
  /** Flip the direction of the current sort. */
  onSortDir: () => void;
  filterCount: number;
  onOpenFilters: () => void;
  /** Library's tile size; leave both out on Audio. */
  gridSize?: GridSize;
  onGridSize?: (v: GridSize) => void;
  /** False hides the sort control: sorting orders files only (folders are always A to Z). */
  showSort?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <PillSwitch
          label="Browse or Favorites"
          value={browse}
          onChange={onBrowse}
          options={[
            { id: "browse", label: "Browse" },
            { id: "favorites", label: "Favorites" },
          ]}
        />
        {browse === "favorites" && favoritesLayout !== undefined && onFavoritesLayout && (
          <PillSwitch
            label="Favorites layout"
            value={favoritesLayout}
            onChange={onFavoritesLayout}
            options={[
              { id: "folders", label: "By folder" },
              { id: "all", label: "All" },
            ]}
          />
        )}
        {kind !== undefined && onKind && (
          <PillSwitch
            label="Kind"
            value={kind}
            onChange={onKind}
            options={[
              { id: "all", label: "All" },
              { id: "image", label: "Photos" },
              { id: "video", label: "Videos" },
            ]}
          />
        )}
        {gridSize !== undefined && onGridSize && (
          <PillSwitch
            label="Tile size"
            value={gridSize}
            onChange={onGridSize}
            options={(Object.keys(GRID_SIZES) as GridSize[]).map((id) => ({
              id,
              label: GRID_SIZES[id].label,
            }))}
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <QuickSearch value={search} onChange={onSearch} />
        {showSort && (
          <>
            <Select value={sort} onValueChange={(v) => onSort(v as ObsSort)}>
              <SelectTrigger aria-label="Sort" className={cn(OB_CONTROL, "w-auto gap-2 text-xs")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    Sort: {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <SortDirButton dir={sortDir} onToggle={onSortDir} className={OB_ICON_CONTROL} />
          </>
        )}
        <ObButton
          type="button"
          variant="outline"
          size="sm"
          aria-label="Filters"
          onClick={onOpenFilters}
        >
          <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
          Filters
          {filterCount > 0 && <span className="ml-1.5 text-primary">{filterCount}</span>}
        </ObButton>
      </div>
    </div>
  );
}
