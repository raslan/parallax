import { useMemo } from "react";
import { favoriteEntries, favoriteFolders } from "@/lib/observatoryCatalogue";
import type { ObsFolder } from "@/types/observatory";
import { useCoverColors } from "./useCoverColors";
import { useObservatoryLibrary } from "./useObservatoryLibrary";

const EMPTY = new Map<string, ObsFolder>();

/**
 * The folders that hold favorites, by relPath, so their alias and name can be shown.
 * Pass `enabled` false while no favorites view is open.
 */
export function useFavoriteFolders(
  enabled: boolean,
  rootId: number | null,
): Map<string, ObsFolder> {
  const lib = useObservatoryLibrary(enabled ? rootId : null);
  const folders = useMemo(
    () =>
      lib.library && lib.userData
        ? favoriteFolders(lib.library, favoriteEntries(lib.library, lib.userData))
        : [],
    [lib.library, lib.userData],
  );
  const colored = useCoverColors(folders, enabled ? rootId : null);
  return useMemo(
    () => (colored.length === 0 ? EMPTY : new Map(colored.map((f) => [f.relPath, f]))),
    [colored],
  );
}
