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
  });
}
