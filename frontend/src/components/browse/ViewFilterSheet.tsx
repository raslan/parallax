import type { ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { FitSheetContent } from "@/components/FitSheetContent";
import { ToolbarSearch, ViewToggle, type ViewMode } from "@/components/DataToolbar";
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

/**
 * "View & Filter": one button, and a side sheet (a bottom drawer on phones) with the View part
 * (layout, card size, sort) above the Filter part (the query builder, and on a phone the name box;
 * on desktop the page shows that box beside the button). The badge counts filters only. `children` is for a page's own settings, shown between the two parts.
 */
export function ViewFilterSheet<T, S extends string>({
  layout,
  sort,
  search,
  onSearch,
  registry,
  builder,
  children,
}: {
  /** The View part's layout and sort. A page with neither (Duplicates) leaves the part out. */
  layout?: {
    mode: ViewMode;
    onMode: (v: ViewMode) => void;
    size: number;
    onSize: (v: number) => void;
  };
  sort?: {
    options: { value: S; label: string }[];
    key: S;
    onKey: (key: S) => void;
    dir: "asc" | "desc";
    onDir: () => void;
  };
  search: string;
  onSearch: (v: string) => void;
  registry: FieldDef<T>[];
  builder: Pick<
    ReturnType<typeof useQueryBuilder<T>>,
    "clauses" | "fieldsByKey" | "addClause" | "removeClause" | "updateClause"
  >;
  children?: ReactNode;
}) {
  const phone = !useIsDesktop();
  const active = activeFilterCount(search, builder.clauses.length);

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={active > 0 ? `View & Filter, ${active} active` : "View & Filter"}
          className="relative max-md:w-9 max-md:px-0 pointer-coarse:h-11 max-md:pointer-coarse:w-11"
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
        side={phone ? "bottom" : "right"}
        className={phone ? "rounded-t-xl" : "w-96 max-w-full"}
      >
        <SheetHeader>
          <SheetTitle>View & Filter</SheetTitle>
          <SheetDescription className="sr-only">
            Choose how the files are laid out and which ones show.
          </SheetDescription>
        </SheetHeader>

        {layout && (
          <Section title="Layout">
            <div className="flex items-center justify-between gap-3">
              <ViewToggle value={layout.mode} onChange={layout.onMode} />
              {layout.mode === "grid" && (
                <GridSizeControl value={layout.size} onChange={layout.onSize} />
              )}
            </div>
          </Section>
        )}

        {sort && (
          <Section title="Sort">
            <div className="flex gap-2">
              <Select value={sort.key} onValueChange={(v) => sort.onKey(v as S)}>
                <SelectTrigger aria-label="Sort" className="h-8 min-w-0 flex-1 text-xs">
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
        )}

        {children}

        <Section title="Filters" className="space-y-3 border-t border-border pt-4">
          {phone && (
            <ToolbarSearch
              value={search}
              onChange={onSearch}
              placeholder="Filter by name…"
              className="w-full"
            />
          )}
          <QueryBuilder
            registry={registry}
            clauses={builder.clauses}
            fieldsByKey={builder.fieldsByKey}
            onAdd={builder.addClause}
            onRemove={builder.removeClause}
            onUpdate={builder.updateClause}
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
      </FitSheetContent>
    </Sheet>
  );
}
