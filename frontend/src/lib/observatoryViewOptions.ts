import type { LibraryKind, ObsViewOptions } from "@/types/observatory";

export const KIND_OPTIONS: { id: LibraryKind; label: string }[] = [
  { id: "all", label: "All" },
  { id: "image", label: "Photos" },
  { id: "video", label: "Videos" },
];

/**
 * How many things narrow what a page shows: the name filter, a kind other than all, and each
 * filter. Sort, tile size and favorites layout change only how it looks and never count.
 */
export function activeFilterCount({
  search,
  kind,
  builder,
}: Pick<ObsViewOptions, "search" | "kind"> & {
  builder: Pick<ObsViewOptions["builder"], "clauses">;
}): number {
  const name = search.trim() !== "" ? 1 : 0;
  const narrowedKind = kind !== undefined && kind !== "all" ? 1 : 0;
  return name + narrowedKind + builder.clauses.length;
}
