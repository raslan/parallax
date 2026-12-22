import { useMemo } from "react";
import { useFavoritePaths } from "@/hooks/useFavoritePaths";
import type { ShowEpisode } from "@/types/shows";

/** A show's episodes with their Observatory stars; `pending` until the stars are known. */
export function useStarredEpisodes(episodes: ShowEpisode[] | undefined) {
  const paths = useMemo(
    () => (episodes ?? []).flatMap((e) => (e.path ? [e.path] : [])),
    [episodes],
  );
  const { favorites, error } = useFavoritePaths(paths);
  const all = useMemo(
    () =>
      (episodes ?? []).map((e) => ({
        ...e,
        favorite: !!e.path && !!favorites?.has(e.path),
      })),
    [episodes, favorites],
  );
  return { all, pending: !favorites, error };
}
