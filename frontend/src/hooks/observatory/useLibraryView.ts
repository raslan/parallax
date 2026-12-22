import { useCallback, useMemo, useState } from "react";
import { groupByFolder } from "@/lib/observatoryGroups";
import type { FavoritesLayout, LibraryBrowse, LibraryKind, ObsEntry } from "@/types/observatory";
import { useKindFilter } from "./useKindFilter";
import { useEntrySort } from "./useEntrySort";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { useStartFolder } from "./useStartFolder";
import { useCurrentRoot } from "./useCurrentRoot";

/**
 * The Folders page's state: the open folder and open entry live in the URL (`?path=`,
 * `?open=`); kind, sort, Browse/Favorites, the quick name box and the filters are the page's own.
 */
export function useLibraryView() {
  const [kind, setKind] = useState<LibraryKind>("all");
  const { sort, dir, setSort, toggleDir, favoritesFirst, toggleFavoritesFirst } = useEntrySort();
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
  const { rootId, root } = useCurrentRoot();
  const { path, folder, openFolder } = useStartFolder(
    root?.mediaStart ?? null,
    { sort, dir, favoritesFirst },
    rootId,
  );
  const filter = useKindFilter(kind, setKind, path, rootId);
  const favorites = useObservatoryFavorites(rootId);

  const { matches } = filter;
  const visible = useCallback(
    (e: ObsEntry) => e.kind !== "audio" && (kind === "all" || e.kind === kind) && matches(e),
    [kind, matches],
  );

  const entries = useMemo(() => folder.data?.entries.filter(visible) ?? [], [folder.data, visible]);
  const { folderMatches } = filter;
  const subfolders = useMemo(
    // Photos or Videos leaves the folders that hold none, at any depth; the other conditions are
    // about a file's own size, date and so on, which a folder has no value for.
    () =>
      folder.data?.subfolders.filter(
        (f) => folderMatches(f) && (kind === "all" || f.inside[kind] > 0),
      ) ?? [],
    [folder.data, folderMatches, kind],
  );
  const favoriteEntries = useMemo(
    () => favorites.data?.filter(visible) ?? [],
    [favorites.data, visible],
  );
  const favoriteGroups = useMemo(() => groupByFolder(favoriteEntries), [favoriteEntries]);
  // A folder that no longer has a favorite (or is filtered out) drops back to the tile grid.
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
    kind,
    setKind: filter.changeKind,
    registry: filter.offered,
    detections: filter.detections,
    needsDetections: filter.needsDetections,
    sort,
    sortDir: dir,
    setSort,
    toggleSortDir: toggleDir,
    favoritesFirst,
    toggleFavoritesFirst,
    browse,
    setBrowse,
    favoritesLayout,
    setFavoritesLayout,
    builder: filter.builder,
    search: filter.quickText,
    setSearch: filter.setQuickText,
    filtering: filter.active || kind !== "all",
    openFolder,
  };
}
