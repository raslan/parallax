import { useCallback, useMemo, useState } from "react";
import { searchNames } from "@/lib/fileRows";
import { clauseSignature } from "@/lib/organizeScroll";
import { LISTED_FIELDS, organizeFields } from "@/lib/organizeSearch";
import { sortFiles, type FileSortKey } from "@/lib/organizeSort";
import { activeFilterCount } from "@/lib/viewFilter";
import type { SortDir } from "@/components/FileSelectGrid";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useOrganizeTags } from "@/hooks/useOrganizeTags";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import type { FileDetails, OrganizeFile } from "@/types/organize";

/**
 * The filtered and sorted view of the open folder's files: the name box (`search`, which
 * `FolderBrowser` applies to the subfolders too), the query builder over `organizeFields`
 * (files only), the rows they keep (rows carry their streamed details so enriched
 * fields can test them), the order they are shown in, and how many details are still
 * loading while an enriched or tag clause waits on them.
 *
 * It also owns the embedded-tags fetch, because whether tags are needed depends on its
 * own clauses: they are fetched while `tagSource.wanted` (a tag column, the info panel)
 * or while a tag clause exists (`tagsWanted`), never otherwise. Tag clauses are false for
 * a file until its tags arrive. `tagsProgress` hands the loaded tags back for the columns
 * and the panel.
 */
export function useOrganizeFilters(
  fileList: OrganizeFile[],
  detailsProgress: {
    details: Record<string, FileDetails | null>;
    loaded: number;
    total: number;
  },
  sort: { sortKey: FileSortKey; sortDir: SortDir },
  tagSource: { folderPath: string; wanted: boolean },
  fields: typeof organizeFields = organizeFields,
) {
  const { clauses, fieldsByKey, addClause, removeClause, updateClause, evaluate } =
    useQueryBuilder(fields);
  const tagsWanted = clauses.some((c) => c.fieldKey.startsWith("tag_"));
  const tagsProgress = useOrganizeTags(
    tagSource.folderPath,
    fileList,
    tagSource.wanted || tagsWanted || sort.sortKey.startsWith("tag_"),
  );
  const { details } = detailsProgress;
  const { tags } = tagsProgress;
  const [search, setSearch] = useState("");
  // The box finds the folder to open, so it starts empty inside it.
  const [searchedIn, setSearchedIn] = useState(tagSource.folderPath);
  if (searchedIn !== tagSource.folderPath) {
    setSearchedIn(tagSource.folderPath);
    setSearch("");
  }
  const desktop = useIsDesktop();
  const visibleFiles = useMemo(() => {
    const named = searchNames(fileList, search, (f) => f.name);
    if (clauses.length === 0) return named;
    return named.filter((f) => evaluate({ ...f, details: details[f.path], tags: tags?.[f.path] }));
  }, [clauses.length, fileList, search, details, tags, evaluate]);
  // Sorting never changes membership; shift-range selection follows this order.
  const sortedFiles = useMemo(
    () => sortFiles(visibleFiles, details, sort.sortKey, sort.sortDir, tags),
    [visibleFiles, details, sort.sortKey, sort.sortDir, tags],
  );
  const visiblePaths = useMemo(() => sortedFiles.map((f) => f.path), [sortedFiles]);

  // Computed once per list of files (NameGroupChips defers and memoises on this identity).
  const fileNames = useMemo(() => fileList.map((f) => f.name), [fileList]);

  const enrichedActive = clauses.some(
    (c) => !LISTED_FIELDS.has(c.fieldKey) && !c.fieldKey.startsWith("tag_"),
  );
  const detailsPending = enrichedActive
    ? Math.max(0, detailsProgress.total - detailsProgress.loaded)
    : 0;
  const tagsPending = tagsWanted ? Math.max(0, tagsProgress.total - tagsProgress.loaded) : 0;
  const stillLoading = Math.max(detailsPending, tagsPending);

  const pickName = useCallback(
    (text: string) => {
      const dup = clauses.some(
        (c) =>
          c.fieldKey === "name" &&
          c.operator === "contains" &&
          (c.value as { text?: string } | null)?.text === text,
      );
      if (dup) return;
      const id = addClause("name");
      if (id) updateClause(id, { value: { text } });
    },
    [clauses, addClause, updateClause],
  );

  return {
    search,
    setSearch,
    filtered: activeFilterCount(search, clauses.length) > 0,
    // The page scrolls to the top when this changes. Not for a name typed on a phone: its box
    // floats over the page, and the jump would take the results off the screen.
    signature: `${desktop ? search.trim() : ""}|${clauseSignature(clauses)}`,
    clauses,
    fieldsByKey,
    addClause,
    removeClause,
    updateClause,
    visibleFiles,
    sortedFiles,
    visiblePaths,
    fileNames,
    stillLoading,
    tagsWanted,
    tagsProgress,
    pickName,
  };
}
