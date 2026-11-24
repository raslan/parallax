import { useQueries } from "@tanstack/react-query";
import { imageApi, qk } from "@/lib/api";
import type { LiveClip } from "@/types/image";

const CHUNK = 500;

/**
 * Which of `ids` are Live Photos, keyed by image id. Empty while loading or on
 * error, so it never blocks the grid. Requests go out per id range of 500 (the
 * endpoint's cap), so one added id refetches only its own range.
 */
export function useLiveClips(ids: number[]): {
  clips: Record<number, LiveClip>;
  /** Every chunk answered successfully; false while loading or after a failure. */
  ready: boolean;
  /** No chunk is still loading: each one either answered or failed. */
  settled: boolean;
} {
  // Bucket by id range, not position, so adding or removing one id only
  // changes the one chunk it falls in. A range of CHUNK ids holds at most CHUNK
  // distinct ids, which keeps every request within the endpoint's cap.
  const buckets = new Map<number, number[]>();
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) {
    const key = Math.floor(id / CHUNK);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(id);
    else buckets.set(key, [id]);
  }
  const chunks = [...buckets.values()];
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
      settled: results.every((r) => !r.isPending),
    }),
  });
}
