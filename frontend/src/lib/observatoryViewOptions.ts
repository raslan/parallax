import { clauseText } from "@/lib/clauseText";
import { DEFAULT_SORT, defaultSortDir, SORT_OPTIONS } from "@/lib/observatorySort";
import type { LibraryKind, ObsSortDir, ObsViewOptions } from "@/types/observatory";

export const KIND_OPTIONS: { id: LibraryKind; label: string }[] = [
  { id: "all", label: "All" },
  { id: "image", label: "Photos" },
  { id: "video", label: "Videos" },
];

/** One thing that narrows or reorders a page, shown under the control row. */
interface ViewChip {
  id: string;
  label: string;
  /** Set on the sort chip, which draws the direction as an arrow. */
  dir?: ObsSortDir;
  /** Put this one thing back to how it started. */
  remove: () => void;
}

/**
 * What is active on a page: the name filter, the kind, a sort other than the default and each
 * filter. Tile size and favorites layout are preferences and never appear.
 */
export function activeViewChips({
  search,
  onSearch,
  kind,
  onKind,
  sort,
  sortDir,
  onSort,
  showSort,
  builder,
}: Pick<
  ObsViewOptions,
  "search" | "onSearch" | "kind" | "onKind" | "sort" | "sortDir" | "onSort" | "showSort"
> & {
  builder: Pick<ObsViewOptions["builder"], "clauses" | "fieldsByKey" | "removeClause">;
}): ViewChip[] {
  const chips: ViewChip[] = [];
  const name = search.trim();
  if (name !== "") {
    chips.push({ id: "name", label: `Name: ${name}`, remove: () => onSearch("") });
  }
  if (kind !== undefined && kind !== "all" && onKind) {
    const { label } = KIND_OPTIONS.find((o) => o.id === kind)!;
    chips.push({ id: "kind", label: `Show: ${label}`, remove: () => onKind("all") });
  }
  if (showSort && (sort !== DEFAULT_SORT || sortDir !== defaultSortDir(DEFAULT_SORT))) {
    const { label } = SORT_OPTIONS.find((o) => o.value === sort)!;
    chips.push({
      id: "sort",
      label: `Sort: ${label}`,
      dir: sortDir,
      remove: () => onSort(DEFAULT_SORT),
    });
  }
  for (const clause of builder.clauses) {
    const field = builder.fieldsByKey[clause.fieldKey];
    if (!field) continue;
    const text = clauseText(field, clause.operator, clause.value);
    chips.push({
      id: clause.id,
      label:
        field.valueType === "boolean"
          ? field.label
          : `${field.label} ${text.operator} ${text.value}`,
      remove: () => builder.removeClause(clause.id),
    });
  }
  return chips;
}
