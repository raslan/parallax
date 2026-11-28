import { skipToken, useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

/** Search results of one library grouped by kind; idle (not pending) until the query has text. */
export function useObservatorySearch(q: string, rootId: number | null) {
  const trimmed = q.trim();
  return useQuery({
    queryKey: qk.observatory.search(trimmed, rootId),
    queryFn:
      rootId === null || trimmed.length === 0
        ? skipToken
        : () => observatoryApi.search(trimmed, rootId),
  });
}
