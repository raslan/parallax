import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

const NONE: ReadonlySet<string> = new Set();

/**
 * Which of these absolute paths are Observatory favorites, for pages that have no catalogue rows.
 * `favorites` is undefined until known, so a page holds its list back instead of showing none.
 */
export function useFavoritePaths(paths: string[]) {
  const sorted = useMemo(() => [...paths].sort(), [paths]);
  const query = useQuery({
    queryKey: qk.observatory.favoriteMatch(sorted),
    queryFn: () => observatoryApi.matchFavorites(sorted),
    enabled: sorted.length > 0,
    refetchOnMount: "always",
    // A list that grows while open (a sync, a rescan) must not blank on each change.
    placeholderData: keepPreviousData,
  });
  const found = useMemo(
    () => (query.data ? new Set(query.data.favorites) : undefined),
    [query.data],
  );
  const error = query.error ? { error: query.error, retry: () => void query.refetch() } : null;
  return { favorites: sorted.length === 0 ? NONE : error ? undefined : found, error };
}
