import { useState, type ComponentProps } from "react";
import { ToolbarSearch } from "@/components/DataToolbar";
import { FilterChips } from "@/components/browse/FilterChips";
import { ViewFilterSheet } from "@/components/browse/ViewFilterSheet";
import { useIsDesktop } from "@/hooks/useIsDesktop";

/** The name box, View & Filter, and under them a chip for each filter in force. */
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
    <>
      {desktop && (
        <ToolbarSearch
          value={search}
          onChange={onSearch}
          placeholder="Filter by name…"
          className="w-56 shrink-0 transition-[width] duration-200 ease-out tucked:w-8 tucked:[&_input]:pr-0 tucked:[&_input]:placeholder:text-transparent"
        />
      )}
      <ViewFilterSheet
        {...props}
        open={open}
        onOpenChange={(v) => (v ? show(null) : setOpen(false))}
        editClause={editClause}
        triggerClassName="shrink-0 [&>svg]:mr-0 max-md:w-auto max-md:px-3 max-md:pointer-coarse:w-auto max-md:[&>span:first-of-type]:inline tight:w-9 tight:px-0 tight:[&>span:first-of-type]:hidden"
      />
      <FilterChips
        builder={builder}
        name={desktop ? "" : search}
        onEdit={show}
        onEditName={() => show(null)}
        onClearName={() => onSearch("")}
      />
    </>
  );
}
