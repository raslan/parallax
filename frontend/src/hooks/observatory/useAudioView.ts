import { useCallback, useMemo, useState } from "react";
import { AUDIO_SORTS } from "@/lib/fileSort";
import { audioEntryFields } from "@/lib/observatoryFields";
import { groupByFolder } from "@/lib/observatoryGroups";
import type { FavoritesLayout, LibraryBrowse } from "@/types/observatory";
import { useEntryFilter } from "./useEntryFilter";
import { useEntrySort } from "./useEntrySort";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { useStartFolder } from "./useStartFolder";
import { useCurrentRoot } from "./useCurrentRoot";

/**
 * The Audio page's state: the open folder is `?path=` (read in render); Browse/Favorites, sort,
 * the quick name box and the filters are page state.
 */
export function useAudioView() {
  const { rootId, root } = useCurrentRoot();
  const { sort, dir, setSort, toggleDir, favoritesFirst, toggleFavoritesFirst } =
    useEntrySort(AUDIO_SORTS);
  const { path, folder, openFolder } = useStartFolder(
    root?.audioStart ?? null,
    { kind: "audio", sort, dir, favoritesFirst },
    rootId,
  );

  const [browse, setBrowseState] = useState<LibraryBrowse>("browse");
  const [favoritesLayout, setFavoritesLayoutState] = useState<FavoritesLayout>("folders");
  const [favoritesIn, setFavoritesIn] = useState<string | null>(null);
  const setBrowse = useCallback((v: LibraryBrowse) => {
    setBrowseState(v);
    setFavoritesIn(null);
  }, []);
  const setFavoritesLayout = useCallback((v: FavoritesLayout) => {
    setFavoritesLayoutState(v);
    setFavoritesIn(null);
  }, []);
  const filter = useEntryFilter(audioEntryFields, path);
  const favorites = useObservatoryFavorites(rootId);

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
  // A folder that no longer has a favorite (or is filtered out) drops back to the folder list.
  const openFavoriteGroup = useMemo(
    () => favoriteGroups.find((g) => g.relPath === favoritesIn) ?? null,
    [favoriteGroups, favoritesIn],
  );

  return {
    path,
    rootId,
    folder,
    favorites,
    entries,
    subfolders,
    favoriteEntries,
    favoriteGroups,
    openFavoriteGroup,
    setFavoritesIn,
    browse,
    setBrowse,
    favoritesLayout,
    setFavoritesLayout,
    sort,
    sortDir: dir,
    setSort,
    toggleSortDir: toggleDir,
    favoritesFirst,
    toggleFavoritesFirst,
    builder: filter.builder,
    search: filter.quickText,
    setSearch: filter.setQuickText,
    filtering: filter.active,
    openFolder,
  };
}
