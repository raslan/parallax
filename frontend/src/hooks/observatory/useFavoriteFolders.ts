import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import type { ObsFolder, ObsFolderView } from "@/types/observatory";

// Module-level so TanStack can memoise it: the Map only changes when a result does.
const toMap = (results: UseQueryResult<ObsFolderView>[]) =>
  new Map(
    results.flatMap((r) => (r.data ? [[r.data.folder.relPath, r.data.folder] as const] : [])),
  );

/**
 * The folders that hold favorites, by relPath, so their alias and name can be shown. It makes
 * one request per folder; the real backend contract should return them with the favorites list.
 */
export function useFavoriteFolders(paths: string[], rootId?: number): Map<string, ObsFolder> {
  return useQueries({
    queries: paths.map((path) => ({
      queryKey: qk.observatory.folder(path, {}, rootId),
      queryFn: () => observatoryApi.folder(path, {}, rootId),
    })),
    combine: toMap,
  });
}
