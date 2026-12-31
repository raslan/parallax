import type { CardKind } from "@/lib/fileCard";
import { useRef, useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { FitSheetContent } from "@/components/FitSheetContent";
import { ToolbarSearch, ViewToggle, type ViewMode } from "@/components/DataToolbar";
import { CardShapeToggle } from "@/components/CardShapeToggle";
import { GridSizeControl } from "@/components/GridSizeControl";
import { QueryBuilder } from "@/components/QueryBuilder";
import { SortDirButton } from "@/components/SortDir";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import type { FieldDef, useQueryBuilder } from "@/hooks/useQueryBuilder";
import { activeFilterCount } from "@/lib/viewFilter";
import { isEnter } from "@/lib/enterKey";
import { cn } from "@/lib/utils";

function Section({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className ?? "space-y-1.5"}>
      <p className="text-xs text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

interface SheetSort<K extends string> {
  options: { value: K; label: string }[];
  key: K;
  onKey: (key: K) => void;
  dir: "asc" | "desc";
  onDir: () => void;
}

function SortSection<K extends string>({ title, sort }: { title: string; sort: SheetSort<K> }) {
  return (
    <Section title={title}>
      <div className="flex gap-2">
        <Select value={sort.key} onValueChange={(v) => sort.onKey(v as K)}>
          <SelectTrigger aria-label={title} className="h-8 min-w-0 flex-1 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sort.options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <SortDirButton dir={sort.dir} onToggle={sort.onDir} />
      </div>
    </Section>
  );
}

type Layout = {
  mode: ViewMode;
  onMode: (v: ViewMode) => void;
  size: number;
  onSize: (v: number) => void;
};

function LayoutSection({ mode, onMode, size, onSize, cardKind }: Layout & { cardKind?: CardKind }) {
  return (
    <Section title="Layout">
      <div className="flex items-center justify-between gap-3">
        <ViewToggle value={mode} onChange={onMode} />
        {mode === "grid" && <GridSizeControl value={size} onChange={onSize} />}
      </div>
      {mode === "grid" && cardKind && (
        <div className="flex items-center justify-between gap-3 pt-1.5">
          <span className="text-sm">Picture shape</span>
          <CardShapeToggle kind={cardKind} />
        </div>
      )}
    </Section>
  );
}

/**
 * "View & Filter": one button, and a side sheet (a bottom drawer on phones) with the View part
 * (layout, card size, sort) above the Filter part (the query builder, and on a phone the name box;
 * on desktop the page shows that box beside the button). The badge counts filters only. `before`
 * holds a page's own settings above the View part and `children` between the two parts. On a
 * phone, while the name box has the focus, the sheet shows only that box at the top of the screen,
 * undimmed, so the results show above the keyboard.
 */
export function ViewFilterSheet<T, S extends string, F extends string = string>({
  layout,
  cardKind,
  sort,
  folderSort,
  search,
  onSearch,
  registry,
  builder,
  searchLabel,
  extraActive = 0,
  before,
  children,
  className,
  triggerClassName,
  open,
  onOpenChange,
  editClause,
}: {
  /** The View part's layout and sort. A page with neither (Duplicates) leaves the part out. */
  layout?: Layout;
  /** What the cards show, for the shape of their pictures; left out on a page with none. */
  cardKind?: CardKind;
  sort?: SheetSort<S>;
  /** A second sort, for a page whose folders have their own (Organize). */
  folderSort?: SheetSort<F>;
  search: string;
  onSearch: (v: string) => void;
  registry: FieldDef<T>[];
  builder: Pick<
    ReturnType<typeof useQueryBuilder<T>>,
    "clauses" | "fieldsByKey" | "addClause" | "removeClause" | "updateClause"
  >;
  /** The name box's accessible name, where the page's own name box is called something else. */
  searchLabel?: string;
  /** What else narrows the page beyond the name and the conditions (Observatory's kind): counts in the badge. */
  extraActive?: number;
  /** A page's own settings above the View part (Observatory's kind switch). */
  before?: ReactNode;
  children?: ReactNode;
  /** Added to the sheet's body, and to the trigger: for a section with its own control shapes. */
  className?: string;
  triggerClassName?: string;
  /** Given together by a caller that opens the sheet itself (from a filter chip). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The condition to open the editor of. */
  editClause?: string | null;
}) {
  const phone = !useIsDesktop();
  const active = activeFilterCount(search, builder.clauses.length + extraActive);
  const nameRef = useRef<HTMLDivElement>(null);
  const [naming, setNaming] = useState(false);
  const pinned = phone && naming;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={active > 0 ? `View & Filter, ${active} active` : "View & Filter"}
          className={cn(
            "relative max-md:w-9 max-md:px-0 pointer-coarse:h-11 max-md:pointer-coarse:w-11",
            triggerClassName,
          )}
        >
          <SlidersHorizontal className="h-4 w-4 md:mr-2" aria-hidden />
          <span className="max-md:hidden">View & Filter</span>
          {active > 0 && (
            <span
              aria-hidden
              className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-3xs font-semibold tabular-nums text-primary-foreground"
            >
              {active}
            </span>
          )}
        </Button>
      </SheetTrigger>
      <FitSheetContent
        side={pinned ? "top" : phone ? "bottom" : "right"}
        dimmed={!pinned}
        className={cn(
          pinned ? "rounded-b-xl" : phone ? "rounded-t-xl" : "w-96 max-w-full",
          className,
        )}
        // A tap beside the pinned box must not take its focus, or the sheet would move away
        // from under the finger.
        onMouseDown={(e) => {
          if (pinned && !(e.target instanceof HTMLInputElement)) e.preventDefault();
        }}
        onCloseAutoFocus={() => setNaming(false)}
        // The name box is not the first thing the sheet asks for: focusing it on open would
        // raise a phone's keyboard unasked.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
        // In a filled name box Escape clears the text and the sheet stays.
        onEscapeKeyDown={(e) => {
          if (search !== "" && nameRef.current?.contains(e.target as Node)) e.preventDefault();
        }}
      >
        <SheetHeader className={cn(pinned && "sr-only")}>
          <SheetTitle>View & Filter</SheetTitle>
          <SheetDescription className="sr-only">
            Choose how the files are laid out and which ones show.
          </SheetDescription>
        </SheetHeader>

        {phone && (
          <div
            // Only watches focus and Enter from the search box inside.
            role="presentation"
            ref={nameRef}
            // Room for the close button, which sits beside the box while it is at the top.
            className={cn(pinned && "pr-8")}
            onFocus={() => setNaming(true)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setNaming(false);
            }}
            onKeyDown={(e) => {
              if (pinned && isEnter(e) && e.target instanceof HTMLInputElement) e.target.blur();
            }}
          >
            <ToolbarSearch
              value={search}
              onChange={onSearch}
              placeholder="Filter by name…"
              label={searchLabel}
              className="w-full"
            />
          </div>
        )}
        {pinned && (
          <p className="text-xs text-muted-foreground">
            Results update below. Press Done on the keyboard to go back.
          </p>
        )}
        {/* Hidden, not unmounted, so the filter builder keeps what it holds. */}
        <div className="contents" hidden={pinned}>
          {before}

          {layout && <LayoutSection {...layout} cardKind={cardKind} />}

          {folderSort && <SortSection title="Sort folders" sort={folderSort} />}
          {sort && <SortSection title={folderSort ? "Sort files" : "Sort"} sort={sort} />}

          {children}

          <Section title="Filters" className="space-y-3 border-t border-border pt-4">
            <QueryBuilder
              registry={registry}
              clauses={builder.clauses}
              fieldsByKey={builder.fieldsByKey}
              onAdd={builder.addClause}
              onRemove={builder.removeClause}
              onUpdate={builder.updateClause}
              startOpen={editClause}
            />
            {builder.clauses.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => builder.clauses.forEach((c) => builder.removeClause(c.id))}
              >
                Clear filters
              </Button>
            )}
          </Section>
        </div>
      </FitSheetContent>
    </Sheet>
  );
}
