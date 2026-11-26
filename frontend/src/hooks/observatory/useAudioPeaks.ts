import { useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

/**
 * Amplitude peaks (1024 buckets, 0-255) of one audio entry, or null while pending, failed or
 * when `relPath` is null. Callers draw a flat line for null, so a failure never blocks playback.
 */
export function useAudioPeaks(relPath: string | null, rootId?: number): number[] | null {
  const { data } = useQuery({
    queryKey: qk.observatory.peaks(relPath ?? "", rootId),
    queryFn: () => observatoryApi.peaks(relPath ?? "", rootId),
    enabled: relPath !== null,
    retry: 1,
    staleTime: Infinity,
  });
  return relPath === null ? null : (data ?? null);
}
