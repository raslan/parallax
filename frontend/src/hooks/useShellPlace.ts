import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useQueryBuilder, type Clause, type FieldDef } from "@/hooks/useQueryBuilder";
import { patchSection, readSectionPlace, subscribePlace } from "@/lib/place";
import type { CatalogueKind } from "@/types/catalogue";

/** The filters and name search that the pages of one section share, kept for the visit. */
export function useShellPlace<T>(kind: CatalogueKind, registry: FieldDef<T>[]) {
  const section = useSyncExternalStore(subscribePlace, () => readSectionPlace(kind));

  // A filter kept from before an update may name a field or operator that is gone.
  const clauses = useMemo(
    () =>
      section.clauses.filter((c) =>
        registry.some((f) => f.key === c.fieldKey && f.operators.includes(c.operator)),
      ),
    [section.clauses, registry],
  );
  const setClauses = useCallback(
    (update: (prev: Clause[]) => Clause[]) =>
      patchSection(kind, { clauses: update(readSectionPlace(kind).clauses) }),
    [kind],
  );
  const builder = useQueryBuilder(registry, { clauses, setClauses });
  const setSearch = useCallback((search: string) => patchSection(kind, { search }), [kind]);

  return { builder, search: section.search, setSearch };
}
