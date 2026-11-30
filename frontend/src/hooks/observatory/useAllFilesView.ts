import { useMemo, useState } from "react";
import { libraryFields } from "@/lib/observatoryFields";
import type { LibraryBrowse, LibraryKind } from "@/types/observatory";
import { useEntryFilter } from "./useEntryFilter";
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
  const { sort, dir, setSort, toggleDir } = useEntrySort();
  const [browse, setBrowse] = useState<LibraryBrowse>("browse");

  const { rootId } = useCurrentRoot();
  // The quick text belongs to one library: switching library clears it, so a leftover query
  // never hides the new library's files.
  const filter = useEntryFilter(libraryFields, String(rootId ?? ""));
  // The server narrows by kind too, so Photos or Videos never downloads the other kind.
  const all = useObservatoryAll(kind === "all" ? undefined : kind, { sort, dir }, rootId);

  const { matches } = filter;
  const shown = useMemo(
    () =>
      all.data?.filter(
        // Audio has its own page and never appears here.
        (e) => e.kind !== "audio" && (kind === "all" || e.kind === kind) && matches(e),
      ) ?? [],
    [all.data, kind, matches],
  );
  const entries = useMemo(
    () => (browse === "browse" ? shown : shown.filter((e) => e.favorite)),
    [shown, browse],
  );

  return {
    rootId,
    all,
    entries,
    kind,
    setKind,
    sort,
    sortDir: dir,
    setSort,
    toggleSortDir: toggleDir,
    browse,
    setBrowse,
    builder: filter.builder,
    search: filter.quickText,
    setSearch: filter.setQuickText,
    filtering: filter.active || kind !== "all",
  };
}
