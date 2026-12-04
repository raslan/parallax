import { ToolbarSearch, ViewToggle, type ViewMode } from "@/components/DataToolbar";
import { GridSizeControl } from "@/components/GridSizeControl";
import { SelectAllNone } from "@/components/SelectAllNone";

/**
 * The toolbar over the files a page selects from: how many there are, All and None, the search
 * and, where there is a grid, the view switch and card size.
 *
 * In a column too narrow for one line (a phone, a tablet or small window beside the sidebar) the
 * search takes what its line has left, so a line always ends at the right edge; the view switch and
 * card size wrap as one and then stand at the two edges.
 */
export function FileToolbar({
  count,
  noun,
  dragHint = false,
  onAll,
  onNone,
  search,
  onSearchChange,
  view,
}: {
  count: number;
  noun: "file" | "image";
  /** Say on desktop that dragging selects. */
  dragHint?: boolean;
  onAll: () => void;
  onNone: () => void;
  search: string;
  onSearchChange: (v: string) => void;
  /** The grid or list switch, for a page that has both. */
  view?: {
    mode: ViewMode;
    onModeChange: (mode: ViewMode) => void;
    gridSize: number;
    onGridSizeChange: (px: number) => void;
  };
}) {
  return (
    <div className="@container shrink-0">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted-foreground">
          {count} {noun}
          {count !== 1 ? "s" : ""}
          {dragHint && (
            <span className="hidden text-muted-foreground/50 md:inline"> · drag to select</span>
          )}
        </span>
        <SelectAllNone onAll={onAll} onNone={onNone} />
        <ToolbarSearch
          value={search}
          onChange={onSearchChange}
          placeholder={`Search ${noun}s…`}
          // Takes nearly all the spare width, so what shares its line keeps its own size.
          className="@max-2xl:w-32 @max-2xl:grow-[999]"
        />
        {view && (
          <div className="ml-auto flex items-center gap-3 @max-2xl:grow @max-2xl:justify-between">
            <ViewToggle value={view.mode} onChange={view.onModeChange} />
            {view.mode === "grid" && (
              <GridSizeControl value={view.gridSize} onChange={view.onGridSizeChange} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
