import { useSyncExternalStore } from "react";
import { busyFileIds, subscribeJobFiles } from "@/lib/jobFilesStore";
import type { CatalogueKind } from "@/types/catalogue";

/** The files a waiting or running job holds: they cannot be put in another. */
export function useBusyIds(kind: CatalogueKind): ReadonlySet<number> {
  return useSyncExternalStore(subscribeJobFiles, () => busyFileIds(kind));
}
