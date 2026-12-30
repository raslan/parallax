import { req } from "./client";
import type { CatalogueKind } from "@/types/catalogue";
import type { FileDetails } from "@/types/fileDetails";

export const fileDetailsApi = {
  get: (kind: CatalogueKind, id: number) => req<FileDetails>(`/file-details/${kind}/${id}`),
};
