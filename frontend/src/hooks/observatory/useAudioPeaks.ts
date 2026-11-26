import { useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import { isMissing } from "@/lib/api/client";
import { PeaksPending } from "@/lib/api/observatory";

/** About a minute of waiting (30 x the server's 2 s) before a waveform is given up on. */
const MAX_PENDING_RETRIES = 30;

/**
 * Amplitude peaks (1024 buckets, 0-255) of one audio entry, or null while pending, failed or
 * when `relPath` is null. Callers draw a flat line for null, so a failure never blocks playback.
 * A 202 (still being drawn) is a retry after the server's `Retry-After`, so leaving the page
 * cancels it; a 404 is no waveform and is not retried.
 */
export function useAudioPeaks(relPath: string | null, rootId?: number): number[] | null {
  const { data } = useQuery({
    queryKey: qk.observatory.peaks(relPath ?? "", rootId),
    queryFn: () => observatoryApi.peaks(relPath ?? "", rootId),
    enabled: relPath !== null,
    retry: (count, err) =>
      err instanceof PeaksPending ? count < MAX_PENDING_RETRIES : !isMissing(err) && count < 1,
    retryDelay: (_count, err) => (err instanceof PeaksPending ? err.retryAfter * 1000 : 1000),
    staleTime: Infinity,
  });
  return relPath === null ? null : (data ?? null);
}
