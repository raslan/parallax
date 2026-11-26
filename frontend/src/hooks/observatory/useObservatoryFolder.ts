import { useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import type { ObsFolderOptions } from "@/types/observatory";

/** One folder of the Observatory library: its crumbs, subfolders and entries. */
export function useObservatoryFolder(path: string, opts: ObsFolderOptions = {}) {
  return useQuery({
    queryKey: qk.observatory.folder(path, opts),
    queryFn: () => observatoryApi.folder(path, opts),
    // A new sort keeps the same folder on screen; opening another folder starts pending.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[2] === path ? prev : undefined),
  });
}
