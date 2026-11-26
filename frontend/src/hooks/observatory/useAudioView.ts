import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { audioFields } from "@/lib/observatoryFields";
import { groupByFolder } from "@/lib/observatoryGroups";
import type { FavoritesLayout, LibraryBrowse } from "@/types/observatory";
import { useEntryFilter } from "./useEntryFilter";
import { useEntrySort } from "./useEntrySort";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { useObservatoryFolder } from "./useObservatoryFolder";
import { useObservatoryRoot } from "./useObservatoryRoot";

/**
 * The Audio page's state: the open folder is `?path=` (read in render); Browse/Favorites, sort,
 * the quick name box and the filters are page state.
 */
export function useAudioView() {
  const [params, setParams] = useSearchParams();
  const path = params.get("path") ?? "";
  const [browse, setBrowse] = useState<LibraryBrowse>("browse");
  const [favoritesLayout, setFavoritesLayout] = useState<FavoritesLayout>("folders");
  const { sort, dir, setSort, toggleDir } = useEntrySort();
  const filter = useEntryFilter(audioFields, path);

  const root = useObservatoryRoot();
  const folder = useObservatoryFolder(path, { kind: "audio", sort, dir });
  const favorites = useObservatoryFavorites();

  const { matches } = filter;
  const entries = useMemo(() => folder.data?.entries.filter(matches) ?? [], [folder.data, matches]);
  const { folderMatches } = filter;
  const subfolders = useMemo(
    () => folder.data?.subfolders.filter(folderMatches) ?? [],
    [folder.data, folderMatches],
  );
  const favoriteEntries = useMemo(
    () => favorites.data?.filter((e) => e.kind === "audio" && matches(e)) ?? [],
    [favorites.data, matches],
  );

  const favoriteGroups = useMemo(() => groupByFolder(favoriteEntries), [favoriteEntries]);

  const openFolder = useCallback(
    (relPath: string) => {
      setParams(relPath ? { path: relPath } : {});
    },
    [setParams],
  );

  return {
    path,
    root,
    folder,
    favorites,
    entries,
    subfolders,
    favoriteEntries,
    favoriteGroups,
    browse,
    setBrowse,
    favoritesLayout,
    setFavoritesLayout,
    sort,
    sortDir: dir,
    setSort,
    toggleSortDir: toggleDir,
    builder: filter.builder,
    search: filter.quickText,
    setSearch: filter.setQuickText,
    filtering: filter.active,
    openFolder,
  };
}
