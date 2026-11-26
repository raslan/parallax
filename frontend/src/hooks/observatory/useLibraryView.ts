import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { libraryFields } from "@/lib/observatoryFields";
import { groupByFolder } from "@/lib/observatoryGroups";
import type {
  FavoritesLayout,
  LibraryBrowse,
  LibraryKind,
  ObsEntry,
  ObsSort,
} from "@/types/observatory";
import { useObservatoryFavorites } from "./useObservatoryFavorites";
import { useObservatoryFolder } from "./useObservatoryFolder";
import { useObservatoryRoot } from "./useObservatoryRoot";

/**
 * The Library page's state: the open folder and open entry live in the URL (`?path=`,
 * `?open=`); kind, sort, Browse/Favorites and the filters are the page's own.
 */
export function useLibraryView() {
  const [params, setParams] = useSearchParams();
  const path = params.get("path") ?? "";

  const [kind, setKind] = useState<LibraryKind>("all");
  const [sort, setSort] = useState<ObsSort>("name");
  const [browse, setBrowse] = useState<LibraryBrowse>("browse");
  const [favoritesLayout, setFavoritesLayout] = useState<FavoritesLayout>("folders");
  const builder = useQueryBuilder(libraryFields);

  const root = useObservatoryRoot();
  const folder = useObservatoryFolder(path, { sort });
  const favorites = useObservatoryFavorites();

  const { evaluate } = builder;
  const visible = useCallback(
    (e: ObsEntry) => e.kind !== "audio" && (kind === "all" || e.kind === kind) && evaluate(e),
    [kind, evaluate],
  );

  const entries = useMemo(() => folder.data?.entries.filter(visible) ?? [], [folder.data, visible]);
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
    favoriteEntries,
    favoriteGroups,
    kind,
    setKind,
    sort,
    setSort,
    browse,
    setBrowse,
    favoritesLayout,
    setFavoritesLayout,
    builder,
    openFolder,
  };
}
