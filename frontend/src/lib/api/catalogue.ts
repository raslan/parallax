import { req } from "./client";
import type { ScopeOptions } from "./scopeQuery";
import type { CatalogueHeavy, CatalogueKind, CatalogueRow, HeavyField } from "@/types/catalogue";

export const catalogueApi = {
  /** Every file of one kind in a library folder, as slim rows. */
  getCatalogue: (folderId: number, kind: CatalogueKind) =>
    req<CatalogueRow[]>(`/catalogue?folder_id=${folderId}&kind=${kind}`),

  /** Values too big for the slim row, for the named fields and one folder scope. Join by `id`. */
  getCatalogueHeavy: (
    folderId: number,
    kind: CatalogueKind,
    fields: HeavyField[],
    scope: ScopeOptions = {},
  ) => {
    const query = new URLSearchParams({
      folder_id: String(folderId),
      kind,
      fields: fields.join(","),
    });
    if (scope.folder !== undefined) query.set("folder", scope.folder);
    if (scope.recurse !== undefined) query.set("recurse", String(scope.recurse));
    return req<CatalogueHeavy[]>(`/catalogue/heavy?${query}`);
  },
};
