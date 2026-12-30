import { useState, type ComponentProps } from "react";
import { ToolbarSearch } from "@/components/DataToolbar";
import { FilterChips } from "@/components/browse/FilterChips";
import { ViewFilterSheet } from "@/components/browse/ViewFilterSheet";
import { useIsDesktop } from "@/hooks/useIsDesktop";

/** The name box, View & Filter, and a chip for each filter in force, over a page's files. */
export function FilterRow<T, S extends string, F extends string>(
  props: Omit<
    ComponentProps<typeof ViewFilterSheet<T, S, F>>,
    "open" | "onOpenChange" | "editClause"
  >,
) {
  const { search, onSearch, builder } = props;
  const desktop = useIsDesktop();
  const [open, setOpen] = useState(false);
  const [editClause, setEditClause] = useState<string | null>(null);

  const show = (clause: string | null) => {
    setEditClause(clause);
    setOpen(true);
  };

  return (
    <div className="contents md:flex md:basis-full md:flex-wrap md:items-center md:gap-2">
      {desktop && (
        <ToolbarSearch
          value={search}
          onChange={onSearch}
          placeholder="Filter by name…"
          className="w-56"
        />
      )}
      <ViewFilterSheet
        {...props}
        open={open}
        onOpenChange={(v) => (v ? show(null) : setOpen(false))}
        editClause={editClause}
      />
      <FilterChips
        builder={builder}
        name={desktop ? "" : search}
        onEdit={show}
        onEditName={() => show(null)}
        onClearName={() => onSearch("")}
      />
    </div>
  );
}
