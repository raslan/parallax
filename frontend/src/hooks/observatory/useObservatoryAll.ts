import { skipToken, useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import type { ObsSort, ObsSortDir } from "@/types/observatory";

/** Every photo and video in one library, sorted like a folder. Idle while `rootId` is null. */
export function useObservatoryAll(
  kind: "video" | "image" | undefined,
  opts: { sort: ObsSort; dir: ObsSortDir },
  rootId: number | null,
) {
  return useQuery({
    queryKey: qk.observatory.allFiles(kind, opts.sort, opts.dir, rootId),
    queryFn: rootId === null ? skipToken : () => observatoryApi.allFiles(kind, opts, rootId),
    // A new sort or direction keeps the grid on screen; another library, or another kind, starts
    // pending so an old library's or kind's tiles are never shown.
    placeholderData: (prev, prevQuery) =>
      prevQuery !== undefined && prevQuery.queryKey[2] === kind && prevQuery.queryKey[5] === rootId
        ? prev
        : undefined,
  });
}
