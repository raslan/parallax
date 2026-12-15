import { useMemo } from "react";
import { useWorkerRequest } from "@/hooks/useWorkerRequest";
import type { ImageClusterRequest, ImageClusterResponse, ImageGroup } from "@/lib/clusterImages";
import type { DuplicateCriteria } from "@/types/duplicate";
import type { ImageFile } from "@/types/image";

const EMPTY_GROUPS: ImageGroup[] = [];

const createWorker = () =>
  new Worker(new URL("../lib/clusterImages.worker.ts", import.meta.url), { type: "module" });

/** The image twin of `useClusterDuplicates`. */
export function useClusterImages(files: ImageFile[], criteria: DuplicateCriteria) {
  const request = useMemo(() => ({ files, criteria }), [files, criteria]);
  const { response, pending } = useWorkerRequest<ImageClusterRequest, ImageClusterResponse>(
    createWorker,
    request,
    { initialPending: false },
  );
  return { groups: response?.groups ?? EMPTY_GROUPS, isComputing: pending };
}
