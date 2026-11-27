import { useQuery, useQueryClient } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import { invalidateObservatory } from "./invalidateObservatory";
import type { ObsEntry } from "@/types/observatory";

/**
 * The Live Photo clip of a photo, or null. The listing already carries it for a photo the
 * server has paired; for one it has not looked at yet (`liveChecked === false`) this asks once
 * (`POST /live-clips`) when the photo is opened, and refreshes the listings if a clip turns up,
 * since the Library then hides it.
 */
export function useLiveClip(entry: ObsEntry, rootId?: number): string | null {
  const qc = useQueryClient();
  const isPhoto = entry.kind === "image" && !entry.missing;
  const ask = isPhoto && entry.liveChecked === false;
  const asked = useQuery({
    queryKey: qk.observatory.liveClip(entry.relPath, rootId),
    queryFn: async () => {
      const res = await observatoryApi.liveClips([entry.relPath], rootId);
      const clip = res.clips[entry.relPath] ?? null;
      if (clip) void invalidateObservatory(qc);
      return clip;
    },
    enabled: ask,
    staleTime: Infinity,
    retry: false,
  });

  if (!isPhoto) return null;
  if (!ask) return entry.liveClip ?? null;
  return asked.data ?? null;
}
