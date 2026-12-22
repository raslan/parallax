import { useQuery } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { favoriteWarning } from "@/lib/favoriteWarning";

/**
 * The favorite warning for deleting a show's files, or one source's videos. `warning` is
 * undefined while unknown, and the delete must wait for it.
 */
export function useShowFavoriteWarning(showId: number, enabled: boolean, sourceId?: number) {
  const query = useQuery({
    queryKey: [...qk.showRemoval(showId), "favorites", sourceId ?? "all"],
    queryFn: async () => {
      const episodes = await api.listShowEpisodes(showId);
      return favoriteWarning(
        episodes.flatMap((e) =>
          e.path && (sourceId === undefined || e.source_id === sourceId) ? [e.path] : [],
        ),
      );
    },
    enabled,
    // An answer from an earlier opening must never clear a delete.
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  return {
    warning: query.isError || query.isFetching ? undefined : query.data,
    warningError: query.isError
      ? getErrorMessage(query.error, "Could not check Observatory favorites")
      : null,
  };
}
