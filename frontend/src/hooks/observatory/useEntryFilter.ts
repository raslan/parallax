import { useCallback, useState } from "react";
import { useQueryBuilder, type FieldDef } from "@/hooks/useQueryBuilder";
import { nameMatches } from "@/lib/observatoryFields";
import type { ObsEntry, ObsFolder } from "@/types/observatory";

/**
 * What narrows a page: the quick name box (files and folders) and the Filters sheet's conditions
 * (files). The same
 * for Library and Audio (each passes its own fields). The quick text belongs to one folder:
 * `folderKey` changing clears it, so a leftover query never hides the next folder's files.
 */
export function useEntryFilter(fields: FieldDef<ObsEntry>[], folderKey: string) {
  const builder = useQueryBuilder(fields);
  const [quick, setQuick] = useState({ folderKey, text: "" });
  const quickText = quick.folderKey === folderKey ? quick.text : "";
  const setQuickText = useCallback((text: string) => setQuick({ folderKey, text }), [folderKey]);
  const { evaluate } = builder;
  const matches = useCallback(
    (e: ObsEntry) => nameMatches(e.name, quickText) && evaluate(e),
    [quickText, evaluate],
  );
  // The Filters conditions are about files, so only the quick text narrows folders.
  const folderMatches = useCallback(
    (f: ObsFolder) => nameMatches(f.alias ?? f.name, quickText),
    [quickText],
  );
  return {
    builder,
    quickText,
    setQuickText,
    matches,
    folderMatches,
    /** Something is narrowing the list (for an empty-state message). */
    active: quickText.trim() !== "" || builder.clauses.length > 0,
  };
}
