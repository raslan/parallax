import { skipToken, useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import type { ObsFolderOptions } from "@/types/observatory";

/** One folder of an Observatory library: its crumbs, subfolders and entries. Idle while `rootId` is null. */
export function useObservatoryFolder(path: string, opts: ObsFolderOptions, rootId: number | null) {
  return useQuery({
    queryKey: qk.observatory.folder(path, opts, rootId),
    queryFn: rootId === null ? skipToken : () => observatoryApi.folder(path, opts, rootId),
    // A new sort keeps the same folder on screen; opening another folder, or another library, starts pending.
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[2] === path && prevQuery.queryKey[4] === rootId ? prev : undefined,
  });
}
