import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import type { LibraryBrowse } from "@/types/observatory";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { useObservatoryFolder } from "./useObservatoryFolder";
import { useObservatoryRoot } from "./useObservatoryRoot";

/** The Audio page's state: the open folder is `?path=` (read in render); Browse/Favorites is page state. */
export function useAudioView() {
  const [params, setParams] = useSearchParams();
  const path = params.get("path") ?? "";
  const [browse, setBrowse] = useState<LibraryBrowse>("browse");

  const root = useObservatoryRoot();
  const folder = useObservatoryFolder(path, { kind: "audio", sort: "name" });
  const favorites = useObservatoryFavorites();

  const favoriteEntries = useMemo(
    () => favorites.data?.filter((e) => e.kind === "audio") ?? [],
    [favorites.data],
  );

  const openFolder = useCallback(
    (relPath: string) => {
      setParams(relPath ? { path: relPath } : {});
    },
    [setParams],
  );

  return { path, root, folder, favorites, favoriteEntries, browse, setBrowse, openFolder };
}
