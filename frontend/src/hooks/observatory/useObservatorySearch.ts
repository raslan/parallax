import { useMemo } from "react";
import { search } from "@/lib/observatoryCatalogue";
import { asView, useObservatoryLibrary } from "./useObservatoryLibrary";

/** Search results of one library grouped by kind; nothing until the query has text. */
export function useObservatorySearch(q: string, rootId: number | null) {
  const trimmed = q.trim();
  const lib = useObservatoryLibrary(trimmed.length === 0 ? null : rootId);
  const result = useMemo(
    () => (lib.library ? search(lib.library, trimmed) : undefined),
    [lib.library, trimmed],
  );
  return asView(lib, result);
}
