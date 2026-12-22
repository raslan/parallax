import { useMemo, useState } from "react";
import type { LibraryBrowse, LibraryKind } from "@/types/observatory";
import { useKindFilter } from "./useKindFilter";
import { useEntrySort } from "./useEntrySort";
import { useObservatoryAll } from "./useObservatoryAll";
import { useCurrentRoot } from "./useCurrentRoot";

/**
 * The Library landing page's state: kind, sort, Browse/Favorites, the quick name box and the
 * filters are the page's own. Every photo and video of the current library comes in one request;
 * Favorites is that same list narrowed to `favorite`, so the chosen sort and kind still apply.
 */
export function useAllFilesView() {
  const [kind, setKind] = useState<LibraryKind>("all");
  const { sort, dir, setSort, toggleDir, favoritesFirst, toggleFavoritesFirst } = useEntrySort();
  const [browse, setBrowse] = useState<LibraryBrowse>("browse");

  const { rootId } = useCurrentRoot();
  // The quick text belongs to one library: switching library clears it, so a leftover query
  // never hides the new library's files.
  const filter = useKindFilter(kind, setKind, String(rootId ?? ""), rootId);
  // The server narrows by kind too, so Photos or Videos never downloads the other kind.
  const all = useObservatoryAll(
    kind === "all" ? undefined : kind,
    { sort, dir, favoritesFirst },
    rootId,
  );

  const { matches } = filter;
  // The server never returns audio and already narrows by kind; only the page's own narrowing is left.
  const shown = useMemo(() => all.data?.filter((e) => matches(e)) ?? [], [all.data, matches]);
  const entries = useMemo(
    () => (browse === "browse" ? shown : shown.filter((e) => e.favorite)),
    [shown, browse],
  );

  return {
    rootId,
    all,
    entries,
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
    builder: filter.builder,
    search: filter.quickText,
    setSearch: filter.setQuickText,
    filtering: filter.active || kind !== "all",
  };
}
