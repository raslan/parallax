import { useMemo } from "react";
import { allFiles } from "@/lib/observatoryCatalogue";
import type { ObsSort, ObsSortDir } from "@/types/observatory";
import { asView, useObservatoryLibrary } from "./useObservatoryLibrary";

/** Every photo and video in one library, sorted like a folder, from the library's start folder down. */
export function useObservatoryAll(
  kind: "video" | "image" | undefined,
  opts: { sort: ObsSort; dir: ObsSortDir; favoritesFirst?: boolean },
  rootId: number | null,
) {
  const lib = useObservatoryLibrary(rootId);
  const under = lib.root?.mediaStart ?? "";
  const { sort, dir, favoritesFirst } = opts;
  const list = useMemo(
    () =>
      lib.library ? allFiles(lib.library, kind, { sort, dir, favoritesFirst }, under) : undefined,
    [lib.library, kind, sort, dir, favoritesFirst, under],
  );
  return asView(lib, list);
}
