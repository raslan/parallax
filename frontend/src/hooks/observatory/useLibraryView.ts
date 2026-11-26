import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { observatoryFields } from "@/lib/observatoryFields";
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

const parentOf = (relPath: string) => relPath.slice(0, Math.max(0, relPath.lastIndexOf("/")));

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
  const builder = useQueryBuilder(observatoryFields);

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
  const favoriteGroups = useMemo(() => {
    const groups = new Map<string, ObsEntry[]>();
    for (const e of favoriteEntries) {
      const key = parentOf(e.relPath);
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
    return [...groups]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([relPath, list]) => ({
        relPath,
        entries: list,
      }));
  }, [favoriteEntries]);

  const openFolder = useCallback(
    (relPath: string) => {
      setParams(relPath ? { path: relPath } : {});
    },
    [setParams],
  );
  const openEntry = useCallback(
    (entry: ObsEntry) => {
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("open", entry.relPath);
        return next;
      });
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
    openEntry,
  };
}
