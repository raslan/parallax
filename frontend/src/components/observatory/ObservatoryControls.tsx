import { GalleryVertical, LayoutGrid, Star } from "lucide-react";
import { ViewFilterSheet } from "@/components/browse/ViewFilterSheet";
import { ToolbarSearch } from "@/components/DataToolbar";
import { Switch } from "@/components/ui/switch";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { OB_CONTROL } from "@/lib/observatoryControls";
import { GRID_SIZES, type GridSize } from "@/lib/observatoryGrid";
import { SORT_OPTIONS } from "@/lib/observatorySort";
import { KIND_OPTIONS } from "@/lib/observatoryViewOptions";
import type { LibraryBrowse, ObsSort, ObsViewOptions } from "@/types/observatory";
import { cn } from "@/lib/utils";
import { ObButton } from "./ObButton";
import { PillSwitch } from "./PillSwitch";

const ROW_BUTTON = cn(
  OB_CONTROL,
  "shrink-0 rounded-(--ob-radius-pill) text-xs max-md:w-9 max-md:px-0 max-md:pointer-coarse:w-11",
);
const ROW_LABEL = "max-md:hidden";

const SORTS = SORT_OPTIONS.map((o) => ({ value: o.value, label: `Sort: ${o.label}` }));

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

/**
 * The control row of Library, Folders and Audio: Browse/Favorites, Feed where the page has it, and
 * the shared "View & Filter" sheet, which holds everything else. Observatory's own settings (kind,
 * tile size, favorites layout) sit above the shared ones; its badge counts what narrows the page.
 */
export function ObservatoryControls({
  browse,
  onBrowse,
  feed,
  onFeed,
  ...options
}: ObsViewOptions & {
  browse: LibraryBrowse;
  onBrowse: (v: LibraryBrowse) => void;
  feed: boolean;
  onFeed?: () => void;
}) {
  const desktop = useIsDesktop();
  const { kind, onKind, gridSize, onGridSize, favoritesLayout, onFavoritesLayout } = options;
  return (
    <div className="flex items-center justify-between gap-2">
      <PillSwitch
        inset
        label="Browse or Favorites"
        value={browse}
        onChange={onBrowse}
        options={[
          { id: "browse", label: "Browse", icon: LayoutGrid },
          { id: "favorites", label: "Favorites", icon: Star },
        ]}
      />
      <div className="flex items-center gap-2">
        {desktop && (
          <ToolbarSearch
            value={options.search}
            onChange={options.onSearch}
            placeholder="Filter by name…"
            label="Filter by file name"
            className="w-56"
          />
        )}
        {feed && (
          <ObButton
            type="button"
            variant="outline"
            aria-label="Feed"
            onClick={onFeed}
            className={ROW_BUTTON}
          >
            <GalleryVertical className="h-4 w-4" aria-hidden />
            <span className={ROW_LABEL}>Feed</span>
          </ObButton>
        )}
        <ViewFilterSheet
          search={options.search}
          onSearch={options.onSearch}
          searchLabel="Filter by file name"
          registry={options.registry}
          builder={options.builder}
          extraActive={kind !== undefined && kind !== "all" ? 1 : 0}
          sort={
            options.showSort
              ? {
                  options: SORTS,
                  key: options.sort,
                  onKey: (key) => options.onSort(key as ObsSort),
                  dir: options.sortDir,
                  onDir: options.onSortDir,
                }
              : undefined
          }
          className="ob-shell outline-hidden"
          triggerClassName={cn(ROW_BUTTON, "relative")}
          // Favorites views hold starred files only, so there is nothing to put first.
          children={
            options.showSort &&
            browse !== "favorites" && (
              <label className="flex items-center justify-between gap-3 text-xs pointer-coarse:min-h-11">
                Favorites first
                <Switch
                  checked={options.favoritesFirst}
                  onCheckedChange={options.onFavoritesFirst}
                />
              </label>
            )
          }
          before={
            <>
              {kind !== undefined && onKind && (
                <Section title="Show">
                  <PillSwitch label="Show" value={kind} onChange={onKind} options={KIND_OPTIONS} />
                </Section>
              )}
              {gridSize !== undefined && onGridSize && (
                <Section title="Tile size">
                  <PillSwitch
                    label="Tile size"
                    value={gridSize}
                    onChange={onGridSize}
                    options={(Object.keys(GRID_SIZES) as GridSize[]).map((id) => ({
                      id,
                      label: GRID_SIZES[id].label,
                    }))}
                  />
                </Section>
              )}
              {browse === "favorites" && favoritesLayout !== undefined && onFavoritesLayout && (
                <Section title="Favorites layout">
                  <PillSwitch
                    label="Favorites layout"
                    value={favoritesLayout}
                    onChange={onFavoritesLayout}
                    options={[
                      { id: "folders", label: "By folder" },
                      { id: "all", label: "All" },
                    ]}
                  />
                </Section>
              )}
            </>
          }
        />
      </div>
    </div>
  );
}
