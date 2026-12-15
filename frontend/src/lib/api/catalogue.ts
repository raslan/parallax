import { req } from "./client";
import type { CatalogueKind, CatalogueRow } from "@/types/catalogue";

export const catalogueApi = {
  /** Every file of one kind in a library folder, as slim rows. */
  getCatalogue: (folderId: number, kind: CatalogueKind) =>
    req<CatalogueRow[]>(`/catalogue?folder_id=${folderId}&kind=${kind}`),
};
