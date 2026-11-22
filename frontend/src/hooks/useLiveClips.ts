import { useQueries } from "@tanstack/react-query";
import { imageApi, qk } from "@/lib/api";
import type { LiveClip } from "@/types/image";

const CHUNK = 500;

/**
 * Which of `ids` are Live Photos, keyed by image id. Empty while loading or on
 * error, so it never blocks the grid. Requests go out in chunks of 500 (the
 * endpoint's cap).
 */
export function useLiveClips(ids: number[]): {
  clips: Record<number, LiveClip>;
  /** Every chunk answered successfully; false while loading or after a failure. */
  ready: boolean;
} {
  const sorted = [...ids].sort((a, b) => a - b);
  const chunks: number[][] = [];
  for (let i = 0; i < sorted.length; i += CHUNK) chunks.push(sorted.slice(i, i + CHUNK));
  return useQueries({
    queries: chunks.map((chunk) => ({
      queryKey: qk.imageLiveClips(chunk),
      queryFn: () => imageApi.liveClips(chunk),
    })),
    combine: (results) => ({
      clips: Object.assign({}, ...results.map((r) => r.data?.clips ?? {})) as Record<
        number,
        LiveClip
      >,
      ready: results.every((r) => r.isSuccess),
    }),
  });
}
