/**
 * How many things narrow what a page shows: the name filter and each filter clause. Sort, layout
 * and card size change only how the files look, so they never count.
 */
export function activeFilterCount(search: string, clauseCount: number): number {
  return (search.trim() !== "" ? 1 : 0) + clauseCount;
}
