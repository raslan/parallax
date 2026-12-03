import { GalleryVertical, LayoutGrid, SlidersHorizontal, Star } from "lucide-react";
import { Sheet, SheetTrigger } from "@/components/ui/sheet";
import { OB_CONTROL } from "@/lib/observatoryControls";
import { activeViewChips } from "@/lib/observatoryViewOptions";
import type { LibraryBrowse, ObsViewOptions } from "@/types/observatory";
import { cn } from "@/lib/utils";
import { ObButton } from "./ObButton";
import { PillSwitch } from "./PillSwitch";
import { ViewChips } from "./ViewChips";
import { ViewOptionsSheet } from "./ViewOptionsSheet";

/** A square icon on phone; from `md` up it also shows its name. */
const ROW_BUTTON = cn(
  OB_CONTROL,
  "shrink-0 rounded-(--ob-radius-pill) text-xs max-md:w-9 max-md:px-0 max-md:pointer-coarse:w-11",
);
const ROW_LABEL = "max-md:hidden";

/**
 * The control row of Library, Folders and Audio: Browse/Favorites, Feed where the page has it, and
 * "View & Filter", whose sheet holds everything else. What is active is listed under the row.
 */
export function ObservatoryControls({
  browse,
  onBrowse,
  feed,
  ...options
}: ObsViewOptions & {
  browse: LibraryBrowse;
  onBrowse: (v: LibraryBrowse) => void;
  /** Whether this page has the Feed button. */
  feed: boolean;
}) {
  // The favorites layout is only a choice while the favorites are showing.
  const view = browse === "favorites" ? options : { ...options, favoritesLayout: undefined };
  const chips = activeViewChips(view);
  return (
    <div className="space-y-2.5">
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
          {feed && (
            <ObButton
              type="button"
              variant="outline"
              aria-label="Feed"
              // The Feed is a later feature; the button holds its place.
              onClick={() => {}}
              className={ROW_BUTTON}
            >
              <GalleryVertical className="h-4 w-4" aria-hidden />
              <span className={ROW_LABEL}>Feed</span>
            </ObButton>
          )}
          <Sheet>
            <SheetTrigger asChild>
              <ObButton
                type="button"
                variant="outline"
                aria-label={
                  chips.length > 0 ? `View & Filter, ${chips.length} active` : "View & Filter"
                }
                className={cn(ROW_BUTTON, "relative")}
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
                <span className={ROW_LABEL}>View & Filter</span>
                {chips.length > 0 && (
                  <span
                    aria-hidden
                    className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-3xs font-semibold tabular-nums text-primary-foreground"
                  >
                    {chips.length}
                  </span>
                )}
              </ObButton>
            </SheetTrigger>
            <ViewOptionsSheet {...view} />
          </Sheet>
        </div>
      </div>
      <ViewChips chips={chips} />
    </div>
  );
}
