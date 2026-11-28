import type { QueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/api";

/**
 * Refetch every cached Observatory view after a change to favorites, names or covers, except
 * waveforms and Live Photo lookups: they depend only on the file, so a star must not download
 * them again (and the lookup itself calls this, so refetching it would loop).
 */
export function invalidateObservatory(qc: QueryClient) {
  return qc.invalidateQueries({
    queryKey: qk.observatory.all(),
    predicate: (query) => query.queryKey[1] !== "peaks" && query.queryKey[1] !== "liveClip",
  });
}
