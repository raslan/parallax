import { useRef, useState, type ReactNode } from "react";
import { FitSheetContent } from "@/components/FitSheetContent";
import { QueryBuilder } from "@/components/QueryBuilder";
import { SortDirButton } from "@/components/SortDir";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { OB_CONTROL, OB_ICON_CONTROL } from "@/lib/observatoryControls";
import { GRID_SIZES, type GridSize } from "@/lib/observatoryGrid";
import { SORT_OPTIONS } from "@/lib/observatorySort";
import { KIND_OPTIONS } from "@/lib/observatoryViewOptions";
import type { ObsSort, ObsViewOptions } from "@/types/observatory";
import { cn } from "@/lib/utils";
import { ObButton } from "./ObButton";
import { PillSwitch } from "./PillSwitch";
import { QuickSearch } from "./QuickSearch";

function Section({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <p className="text-xs text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

/**
 * The body of "View & Filter", inside the caller's `Sheet`: a side sheet, or a bottom drawer on
 * phones, with the same content. On a phone, while the name box has the focus, the sheet holds
 * only that box at the top of the screen, undimmed, so the results show above the keyboard.
 */
export function ViewOptionsSheet({
  search,
  onSearch,
  kind,
  onKind,
  gridSize,
  onGridSize,
  sort,
  sortDir,
  onSort,
  onSortDir,
  showSort,
  favoritesLayout,
  onFavoritesLayout,
  registry,
  builder,
}: ObsViewOptions) {
  const phone = !useIsDesktop();
  const nameRef = useRef<HTMLDivElement>(null);
  const [naming, setNaming] = useState(false);
  const pinned = phone && naming;

  return (
    <FitSheetContent
      side={pinned ? "top" : phone ? "bottom" : "right"}
      dimmed={!pinned}
      // A portal leaves the shell; the class gives the controls Observatory's shapes here too.
      className={cn(
        "ob-shell outline-hidden",
        pinned ? "rounded-b-xl" : phone ? "rounded-t-xl" : "w-96 max-w-full",
      )}
      // A tap beside the pinned box must not take its focus, or the sheet would move away
      // from under the finger.
      onMouseDown={(e) => {
        if (pinned && !(e.target instanceof HTMLInputElement)) e.preventDefault();
      }}
      onCloseAutoFocus={() => setNaming(false)}
      // The name box comes first: focusing it on open would raise a phone's keyboard unasked.
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).focus();
      }}
      // In a filled name box Escape clears the text (QuickSearch) and the sheet stays.
      onEscapeKeyDown={(e) => {
        if (search !== "" && nameRef.current?.contains(e.target as Node)) e.preventDefault();
      }}
    >
      <SheetHeader className={cn(pinned && "sr-only")}>
        <SheetTitle>View & Filter</SheetTitle>
        <SheetDescription className="sr-only">
          Choose what this page shows and in what order.
        </SheetDescription>
      </SheetHeader>
      <div
        ref={nameRef}
        // Room for the close button, which sits beside the box while it is at the top.
        className={cn(pinned && "pr-8")}
        onFocus={() => setNaming(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setNaming(false);
        }}
        onKeyDown={(e) => {
          if (pinned && e.key === "Enter" && e.target instanceof HTMLInputElement) {
            if (!e.nativeEvent.isComposing) e.target.blur();
          }
        }}
      >
        {/* On desktop the page's control row holds this box beside the button. */}
        {phone && <QuickSearch value={search} onChange={onSearch} />}
      </div>
      {pinned && (
        <p className="text-xs text-muted-foreground">
          Results update below. Press Done on the keyboard to go back.
        </p>
      )}
      {/* Hidden, not unmounted, so the filter builder keeps what it holds. */}
      <div className="contents" hidden={pinned}>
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
        {favoritesLayout !== undefined && onFavoritesLayout && (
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
        {showSort && (
          <Section title="Sort">
            <div className="flex gap-2">
              <Select value={sort} onValueChange={(v) => onSort(v as ObsSort)}>
                <SelectTrigger
                  aria-label="Sort"
                  className={cn(OB_CONTROL, "min-w-0 flex-1 gap-2 text-xs")}
                >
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
            </div>
          </Section>
        )}
        <Section title="Filters" className="border-t border-border pt-4">
          <QueryBuilder
            registry={registry}
            clauses={builder.clauses}
            fieldsByKey={builder.fieldsByKey}
            onAdd={builder.addClause}
            onRemove={builder.removeClause}
            onUpdate={builder.updateClause}
          />
          {builder.clauses.length > 0 && (
            <ObButton
              type="button"
              variant="outline"
              size="sm"
              onClick={() => builder.clauses.forEach((c) => builder.removeClause(c.id))}
            >
              Clear filters
            </ObButton>
          )}
        </Section>
      </div>
    </FitSheetContent>
  );
}
