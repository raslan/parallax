import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { evaluateClauses, type FieldDef } from "@/hooks/useQueryBuilder";
import { fieldsFor, nameMatches, type Heavy } from "@/lib/observatoryFields";
import type { LibraryKind, ObsEntry } from "@/types/observatory";
import { useDetections } from "./useDetections";
import { useEntryFilter } from "./useEntryFilter";

const NONE: Heavy = new Map();
const KIND_NAME: Record<LibraryKind, string> = {
  all: "all kinds",
  image: "photos",
  video: "videos",
};

const byKey = (fields: FieldDef<ObsEntry>[]) =>
  Object.fromEntries(fields.map((f) => [f.key, f])) as Record<string, FieldDef<ObsEntry>>;

/**
 * The Library pages' filter: the sheet offers the fields of the chosen kind (see `fieldsFor`), the
 * photos' content detections load only while a condition reads them, and choosing another kind
 * drops the conditions it has no field for, saying so.
 */
export function useKindFilter(
  kind: LibraryKind,
  setKind: (kind: LibraryKind) => void,
  folderKey: string,
  rootId: number | null,
) {
  const offered = useMemo(() => fieldsFor(kind, NONE), [kind]);
  const filter = useEntryFilter(offered, folderKey);
  const { builder, quickText } = filter;
  const { clauses, fieldsByKey, removeClause } = builder;

  const needsDetections = clauses.some((c) => fieldsByKey[c.fieldKey]?.needs === "detections");
  const detections = useDetections(needsDetections, rootId);
  const judge = useMemo(() => byKey(fieldsFor(kind, detections.heavy)), [kind, detections.heavy]);
  const matches = useCallback(
    (e: ObsEntry) => nameMatches(e.name, quickText) && evaluateClauses(clauses, e, judge, {}),
    [quickText, clauses, judge],
  );

  const changeKind = useCallback(
    (next: LibraryKind) => {
      const has = new Set(fieldsFor(next, NONE).map((f) => f.key));
      const dropped = clauses.filter((c) => !has.has(c.fieldKey));
      dropped.forEach((c) => removeClause(c.id));
      if (dropped.length > 0) {
        toast.info(
          `Removed ${dropped.length} ${dropped.length === 1 ? "filter" : "filters"} that ${
            dropped.length === 1 ? "does" : "do"
          } not apply to ${KIND_NAME[next]}`,
        );
      }
      setKind(next);
    },
    [clauses, removeClause, setKind],
  );

  return { ...filter, matches, offered, detections, needsDetections, changeKind };
}
