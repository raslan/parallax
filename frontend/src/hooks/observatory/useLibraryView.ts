import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { libraryFields } from "@/lib/observatoryFields";
import { groupByFolder } from "@/lib/observatoryGroups";
import type { FavoritesLayout, LibraryBrowse, LibraryKind, ObsEntry } from "@/types/observatory";
import { useEntryFilter } from "./useEntryFilter";
import { useEntrySort } from "./useEntrySort";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { useObservatoryFolder } from "./useObservatoryFolder";
import { useObservatoryRoot } from "./useObservatoryRoot";

/**
 * The Library page's state: the open folder and open entry live in the URL (`?path=`,
 * `?open=`); kind, sort, Browse/Favorites, the quick name box and the filters are the page's own.
 */
export function useLibraryView() {
  const [params, setParams] = useSearchParams();
  const path = params.get("path") ?? "";

  const [kind, setKind] = useState<LibraryKind>("all");
  const { sort, dir, setSort, toggleDir } = useEntrySort();
  const [browse, setBrowse] = useState<LibraryBrowse>("browse");
  const [favoritesLayout, setFavoritesLayout] = useState<FavoritesLayout>("folders");
  const filter = useEntryFilter(libraryFields, path);

  const root = useObservatoryRoot();
  const folder = useObservatoryFolder(path, { sort, dir });
  const favorites = useObservatoryFavorites();

  const { matches } = filter;
  const visible = useCallback(
    (e: ObsEntry) => e.kind !== "audio" && (kind === "all" || e.kind === kind) && matches(e),
    [kind, matches],
  );

  const entries = useMemo(() => folder.data?.entries.filter(visible) ?? [], [folder.data, visible]);
  const { folderMatches } = filter;
  const subfolders = useMemo(
    () => folder.data?.subfolders.filter(folderMatches) ?? [],
    [folder.data, folderMatches],
  );
  const favoriteEntries = useMemo(
    () => favorites.data?.filter(visible) ?? [],
    [favorites.data, visible],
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
    kind,
    setKind,
    sort,
    sortDir: dir,
    setSort,
    toggleSortDir: toggleDir,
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
