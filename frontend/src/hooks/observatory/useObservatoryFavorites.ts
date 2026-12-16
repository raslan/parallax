import { useMemo } from "react";
import { favoriteEntries } from "@/lib/observatoryCatalogue";
import { asView, useObservatoryLibrary } from "./useObservatoryLibrary";

/** Every favorite of one library, newest first, including ones whose file has gone missing. */
export function useObservatoryFavorites(rootId: number | null) {
  const lib = useObservatoryLibrary(rootId);
  const list = useMemo(
    () => (lib.library && lib.userData ? favoriteEntries(lib.library, lib.userData) : undefined),
    [lib.library, lib.userData],
  );
  return asView(lib, list);
}
