import { CardShapeToggle } from "@/components/CardShapeToggle";
import { GridSizeControl } from "@/components/GridSizeControl";
import { ViewToggle, type ViewMode } from "@/components/DataToolbar";
import type { SortDir } from "@/components/FileSelectGrid";
import { SortSelect } from "@/components/SortSelect";

/**
 * Subtitles' control strip: the sort, the view toggle, the picture shape and the card-size slider. Sticks to the top
 * of the page scroll so it is always in reach. The slider is the shared global card size, the same
 * setting every other page uses.
 */
export function BrowseControls<K extends string>({
  viewMode,
  onViewMode,
  size,
  onSize,
  fileSort,
}: {
  viewMode: ViewMode;
  onViewMode: (v: ViewMode) => void;
  size: number;
  onSize: (v: number) => void;
  fileSort: {
    label: string;
    options: readonly { value: K; label: string }[];
    value: K;
    dir: SortDir;
    onSort: (key: K) => void;
  };
}) {
  return (
    <div className="sticky top-0 z-30 -mx-4 flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-b bg-background/85 px-4 py-2 backdrop-blur-sm md:-mx-8 md:px-8">
      <SortSelect {...fileSort} />
      {/* On a line of its own below `sm` the group takes the line, with
          the view switch on the left edge in both views and the other control on the right. */}
      <div className="flex items-center gap-3 max-sm:grow max-sm:justify-between">
        <ViewToggle value={viewMode} onChange={onViewMode} />
        {viewMode === "grid" && (
          <>
            <CardShapeToggle kind="video" />
            <GridSizeControl value={size} onChange={onSize} />
          </>
        )}
      </div>
    </div>
  );
}
