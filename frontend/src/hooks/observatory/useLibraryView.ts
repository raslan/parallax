import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { libraryFields } from "@/lib/observatoryFields";
import { groupByFolder } from "@/lib/observatoryGroups";
import type { FavoritesLayout, LibraryBrowse, LibraryKind, ObsEntry } from "@/types/observatory";
import { useEntryFilter } from "./useEntryFilter";
import { useEntrySort } from "./useEntrySort";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { useObservatoryFolder } from "./useObservatoryFolder";
import { useCurrentRoot } from "./useCurrentRoot";

/**
 * The Library page's state: the open folder and open entry live in the URL (`?path=`,
 * `?open=`); kind, sort, Browse/Favorites, the quick name box and the filters are the page's own.
 */
export function useLibraryView() {
  const [params, setParams] = useSearchParams();
  const path = params.get("path") ?? "";

  const [kind, setKind] = useState<LibraryKind>("all");
  const { sort, dir, setSort, toggleDir } = useEntrySort();
  const [browse, setBrowseState] = useState<LibraryBrowse>("browse");
  const [favoritesLayout, setFavoritesLayoutState] = useState<FavoritesLayout>("folders");
  // The folder whose favorites alone are shown (By folder layout); null shows every folder's tile.
  const [favoritesIn, setFavoritesIn] = useState<string | null>(null);
  const setBrowse = useCallback((v: LibraryBrowse) => {
    setBrowseState(v);
    setFavoritesIn(null);
  }, []);
  const setFavoritesLayout = useCallback((v: FavoritesLayout) => {
    setFavoritesLayoutState(v);
    setFavoritesIn(null);
  }, []);
  const filter = useEntryFilter(libraryFields, path);

  const { rootId } = useCurrentRoot();
  const folder = useObservatoryFolder(path, { sort, dir }, rootId);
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

  const openFolder = useCallback(
    (relPath: string, opts?: { replace?: boolean }) => {
      // Opening a folder keeps the library in the URL and drops everything else (`open`, `focus`).
      // `replace` swaps the current entry (the open viewer's) so Back skips it.
      const next: Record<string, string> = {};
      if (rootId !== null) next.root = String(rootId);
      if (relPath) next.path = relPath;
      setParams(next, opts?.replace ? { replace: true } : undefined);
    },
    [rootId, setParams],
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
