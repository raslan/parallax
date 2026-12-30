import { useCallback, useState, useSyncExternalStore } from "react";
import type { SortDir } from "@/components/FileSelectGrid";
import { defaultSortDir, FILE_SORTS, type SortOption } from "@/lib/fileSort";
import { patchSection, readSectionPlace, subscribePlace } from "@/lib/place";
import type { CatalogueKind } from "@/types/catalogue";

const ascending = (): SortDir => "asc";

/**
 * Sort key/direction state shared by pages with a sortable file grid/list —
 * clicking the active column flips direction, clicking a new one resets to that
 * key's default direction (ascending unless `defaultDir` says otherwise, e.g.
 * size/count columns that read best largest-first). Callers still own the actual
 * comparator (it varies per page), this just dedupes the key/dir state and the
 * click-toggle behavior. Pass a module-level `defaultDir` (stable identity).
 */
export function useSort<K extends string>(
  defaultKey: K,
  defaultDir: (key: K) => SortDir = ascending,
) {
  const [sortKey, setSortKey] = useState<K>(defaultKey);
  const [sortDir, setSortDir] = useState<SortDir>(() => defaultDir(defaultKey));

  const toggleSort = useCallback(
    (key: K) => {
      if (key === sortKey) {
        setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      } else {
        setSortKey(key);
        setSortDir(defaultDir(key));
      }
    },
    [sortKey, defaultDir],
  );

  return { sortKey, setSortKey, sortDir, setSortDir, toggleSort };
}

/** A `useSort` as `ViewFilterSheet` takes it: a newly picked key starts in its own direction. */
export const sheetSort = <K extends string>(
  options: SortOption<K>[],
  sort: Pick<ReturnType<typeof useSort<K>>, "sortKey" | "sortDir" | "toggleSort">,
) => ({
  options,
  key: sort.sortKey,
  onKey: sort.toggleSort,
  dir: sort.sortDir,
  onDir: () => sort.toggleSort(sort.sortKey),
});

/**
 * The file sort of a page on the browse shell, shared by the pages of its section. A key of the
 * page's own (Compress's savings) stays on that page and leaves the section's sort alone.
 */
export function useShellSort<K extends string>(
  kind: CatalogueKind,
  options: SortOption<K | "name">[],
) {
  type Key = K | "name";
  const section = useSyncExternalStore(subscribePlace, () => readSectionPlace(kind));
  const [own, setOwn] = useState<{ key: Key; dir: SortDir } | null>(null);

  const shared = options.find((o) => o.value === section.sortKey)?.value ?? "name";
  const sortKey = own?.key ?? shared;
  const sortDir =
    own?.dir ??
    (shared === section.sortKey ? section.sortDir : undefined) ??
    defaultSortDir(sortKey);

  const toggleSort = useCallback(
    (key: Key) => {
      const dir = key !== sortKey ? defaultSortDir(key) : sortDir === "asc" ? "desc" : "asc";
      if (FILE_SORTS.some((o) => o.value === key)) {
        setOwn(null);
        patchSection(kind, { sortKey: key, sortDir: dir });
      } else {
        setOwn({ key, dir });
      }
    },
    [kind, sortKey, sortDir],
  );

  const sort = { sortKey, sortDir, toggleSort };
  return { ...sort, control: sheetSort(options, sort) };
}
