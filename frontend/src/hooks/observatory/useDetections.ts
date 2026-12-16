import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";
import type { Heavy } from "@/lib/observatoryFields";
import { heavyById } from "@/lib/videoFile";
import type { HeavyField } from "@/types/catalogue";

const DETECTIONS: HeavyField[] = ["detections"];
const NONE: Heavy = new Map();

/** The photos' content detections of a library, fetched only while a filter reads them. */
export function useDetections(enabled: boolean, rootId: number | null) {
  const q = useQuery({
    queryKey: qk.catalogueHeavy(rootId ?? 0, "image", DETECTIONS),
    queryFn: () => api.getCatalogueHeavy(rootId ?? 0, "image", DETECTIONS),
    enabled: enabled && rootId !== null,
  });
  const heavy = useMemo<Heavy>(() => (q.data ? heavyById(q.data) : NONE), [q.data]);
  return { heavy, error: q.error, retry: () => void q.refetch(), loading: enabled && q.isPending };
}
