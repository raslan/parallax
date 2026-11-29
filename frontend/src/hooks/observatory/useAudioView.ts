import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { httpStatus } from "@/lib/api/client";
import { audioFields } from "@/lib/observatoryFields";
import { groupByFolder } from "@/lib/observatoryGroups";
import type { FavoritesLayout, LibraryBrowse } from "@/types/observatory";
import { useEntryFilter } from "./useEntryFilter";
import { useEntrySort } from "./useEntrySort";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { useObservatoryFolder } from "./useObservatoryFolder";
import { useCurrentRoot } from "./useCurrentRoot";

/**
 * The Audio page's state: the open folder is `?path=` (read in render); Browse/Favorites, sort,
 * the quick name box and the filters are page state.
 */
export function useAudioView() {
  const [params, setParams] = useSearchParams();
  const { rootId, root } = useCurrentRoot();
  const { sort, dir, setSort, toggleDir } = useEntrySort();
  // An explicit `?path=` (even an empty one, the library's top) wins; without one the page opens
  // in the library's audio start. A start folder that no longer exists falls back to the top.
  const explicit = params.get("path");
  const audioStart = root?.audioStart ?? null;
  const wanted = explicit ?? audioStart ?? "";
  const opts = { kind: "audio", sort, dir } as const;
  const wantedFolder = useObservatoryFolder(wanted, opts, rootId);
  const startGone =
    explicit === null &&
    wanted !== "" &&
    wantedFolder.isError &&
    httpStatus(wantedFolder.error) === 404;
  const topFolder = useObservatoryFolder("", opts, startGone ? rootId : null);
  const path = startGone ? "" : wanted;
  const folder = startGone ? topFolder : wantedFolder;

  const [browse, setBrowseState] = useState<LibraryBrowse>("browse");
  const [favoritesLayout, setFavoritesLayoutState] = useState<FavoritesLayout>("folders");
  // The folder whose favorites alone are shown (By folder layout); null lists every folder.
  const [favoritesIn, setFavoritesIn] = useState<string | null>(null);
  const setBrowse = useCallback((v: LibraryBrowse) => {
    setBrowseState(v);
    setFavoritesIn(null);
  }, []);
  const setFavoritesLayout = useCallback((v: FavoritesLayout) => {
    setFavoritesLayoutState(v);
    setFavoritesIn(null);
  }, []);
  const filter = useEntryFilter(audioFields, path);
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

  const openFolder = useCallback(
    (relPath: string) => {
      // Opening a folder keeps the library in the URL and drops everything else (`open`, `focus`).
      const next: Record<string, string> = {};
      if (rootId !== null) next.root = String(rootId);
      // With an audio start the top must be asked for, or the page would reopen the start folder.
      if (relPath || audioStart) next.path = relPath;
      setParams(next);
    },
    [rootId, audioStart, setParams],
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
    builder: filter.builder,
    search: filter.quickText,
    setSearch: filter.setQuickText,
    filtering: filter.active,
    openFolder,
  };
}
