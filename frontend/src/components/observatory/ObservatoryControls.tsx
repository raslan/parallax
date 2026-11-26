import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { FavoritesLayout, LibraryBrowse, LibraryKind, ObsSort } from "@/types/observatory";
import { PillSwitch } from "./PillSwitch";

/** The Library's control row: Browse/Favorites, kind, sort and the Filters trigger. */
export function LibraryControls({
  browse,
  onBrowse,
  favoritesLayout,
  onFavoritesLayout,
  kind,
  onKind,
  sort,
  onSort,
  filterCount,
  onOpenFilters,
}: {
  browse: LibraryBrowse;
  onBrowse: (v: LibraryBrowse) => void;
  favoritesLayout: FavoritesLayout;
  onFavoritesLayout: (v: FavoritesLayout) => void;
  kind: LibraryKind;
  onKind: (v: LibraryKind) => void;
  sort: ObsSort;
  onSort: (v: ObsSort) => void;
  filterCount: number;
  onOpenFilters: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <PillSwitch
        label="Browse or Favorites"
        value={browse}
        onChange={onBrowse}
        options={[
          { id: "browse", label: "Browse" },
          { id: "favorites", label: "Favorites" },
        ]}
      />
      {browse === "favorites" && (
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
      <Select value={sort} onValueChange={(v) => onSort(v as ObsSort)}>
        <SelectTrigger aria-label="Sort" className="h-8 w-auto gap-2 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="name">Sort: Name</SelectItem>
          <SelectItem value="date">Sort: Date</SelectItem>
          <SelectItem value="size">Sort: Size</SelectItem>
        </SelectContent>
      </Select>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="Filters"
        onClick={onOpenFilters}
      >
        <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
        Filters
        {filterCount > 0 && <span className="ml-1.5 text-primary">{filterCount}</span>}
      </Button>
    </div>
  );
}
