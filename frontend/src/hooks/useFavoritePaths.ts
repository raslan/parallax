import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

const NONE: ReadonlySet<string> = new Set();

/**
 * Which of these absolute paths are Observatory favorites, for pages that have no catalogue rows.
 * `favorites` is the answer for exactly these paths, read since mount, else undefined.
 * `marks` may also be the previous list's answer: for drawing stars only, never to decide.
 */
export function useFavoritePaths(paths: string[]) {
  const sorted = useMemo(() => [...paths].sort(), [paths]);
  const query = useQuery({
    queryKey: qk.observatory.favoriteMatch(sorted),
    queryFn: () => observatoryApi.matchFavorites(sorted),
    enabled: sorted.length > 0,
    // Without both, an answer still fresh in the cache is never read again for a new key.
    staleTime: 0,
    refetchOnMount: "always",
    // A list that grows while open (a sync, a rescan) must not blank on each change.
    placeholderData: keepPreviousData,
  });
  const found = useMemo(
    () => (query.data ? new Set(query.data.favorites) : undefined),
    [query.data],
  );
  const error = query.error ? { error: query.error, retry: () => void query.refetch() } : null;
  if (sorted.length === 0) return { favorites: NONE, marks: NONE, error };
  const read = query.isFetchedAfterMount && !query.isPlaceholderData;
  const marks = !error && (read || query.isPlaceholderData) ? found : undefined;
  return { favorites: read ? marks : undefined, marks, error };
}
