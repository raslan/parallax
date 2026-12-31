import { useClusters } from "@/hooks/useClusters";
import type { ImageGroup } from "@/lib/clusterImages";
import type { DuplicateCriteria } from "@/types/duplicate";
import type { ImageFile } from "@/types/image";

const EMPTY_GROUPS: ImageGroup[] = [];

const createWorker = () =>
  new Worker(new URL("../lib/clusterImages.worker.ts", import.meta.url), { type: "module" });

/** The image twin of `useClusterDuplicates`. */
export function useClusterImages(files: ImageFile[], criteria: DuplicateCriteria) {
  return useClusters(createWorker, files, criteria, EMPTY_GROUPS);
}
