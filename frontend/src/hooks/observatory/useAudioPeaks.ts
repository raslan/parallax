import { skipToken, useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import { isMissing } from "@/lib/api/client";
import { PeaksPending } from "@/lib/api/observatory";

/**
 * About five minutes of waiting (150 x the server's 2 s). The server batches a whole folder's
 * waveforms into one job, so a large folder on a slow disk can take minutes before a given file
 * is ready; the old ~1 minute bound gave up silently.
 */
const MAX_PENDING_RETRIES = 150;

/**
 * Amplitude peaks (1024 buckets, 0-255) of one audio entry, or null while pending, failed or
 * when `relPath` is null. Callers draw a flat line for null, so a failure never blocks playback.
 * A 202 (still being drawn) is a retry after the server's `Retry-After`, so leaving the page
 * cancels it; a 404 is no waveform and is not retried.
 */
export function useAudioPeaks(
  relPath: string | null,
  rootId: number | null,
  file?: { size: number; mtime: number },
): number[] | null {
  const { data } = useQuery({
    // Size too: Compress and Toolbox give the new file the old one's date.
    queryKey: qk.observatory.peaks(relPath ?? "", rootId, file?.size, file?.mtime),
    queryFn:
      relPath === null || rootId === null ? skipToken : () => observatoryApi.peaks(relPath, rootId),
    retry: (count, err) =>
      err instanceof PeaksPending ? count < MAX_PENDING_RETRIES : !isMissing(err) && count < 1,
    retryDelay: (_count, err) =>
      err instanceof PeaksPending ? (err.retryAfter > 0 ? err.retryAfter : 2) * 1000 : 1000,
    staleTime: Infinity,
  });
  return relPath === null ? null : (data ?? null);
}
