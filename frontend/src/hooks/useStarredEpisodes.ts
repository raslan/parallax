import { useMemo } from "react";
import { useFavoritePaths } from "@/hooks/useFavoritePaths";
import type { ShowEpisode } from "@/types/shows";

/**
 * A show's episodes with their Observatory stars. `loading` while there is nothing to draw;
 * `pending` while any star is unknown (its episode's `favorite` is undefined).
 */
export function useStarredEpisodes(episodes: ShowEpisode[] | undefined) {
  const paths = useMemo(
    () => (episodes ?? []).flatMap((e) => (e.path ? [e.path] : [])),
    [episodes],
  );
  const { favorites, marks, error } = useFavoritePaths(paths);
  const all = useMemo(
    () =>
      (episodes ?? []).map((e) => ({
        ...e,
        favorite: !e.path
          ? false
          : favorites
            ? favorites.has(e.path)
            : marks?.has(e.path) || undefined,
      })),
    [episodes, favorites, marks],
  );
  /** For what acts on rows: nothing while any star is unknown. */
  const ifKnown = <T>(rows: T[]): T[] => (favorites ? rows : []);
  return { all, loading: !marks, pending: !favorites, ifKnown, error };
}
