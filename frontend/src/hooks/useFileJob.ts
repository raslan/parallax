import { useSyncExternalStore } from "react";
import { fileJobOf, subscribeJobFiles } from "@/lib/jobFilesStore";
import type { CatalogueKind } from "@/types/catalogue";
import type { FileJob } from "@/types/jobFile";

/** What a job is doing to this file, or did during this visit. Redraws only when that changes. */
export function useFileJob(kind: CatalogueKind, id: number, path: string): FileJob | undefined {
  return useSyncExternalStore(subscribeJobFiles, () => fileJobOf(kind, id, path));
}
