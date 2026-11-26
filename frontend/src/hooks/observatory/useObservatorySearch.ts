import { useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

/** Search results grouped by kind; idle (not pending) until the query has text. */
export function useObservatorySearch(q: string, rootId?: number) {
  const trimmed = q.trim();
  return useQuery({
    queryKey: qk.observatory.search(trimmed, rootId),
    queryFn: () => observatoryApi.search(trimmed, rootId),
    enabled: trimmed.length > 0,
  });
}
