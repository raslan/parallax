import { skipToken, useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import type { ObsFolder } from "@/types/observatory";

// Module-level so TanStack memoises it: the Map changes only when the list does.
const toMap = (folders: ObsFolder[]) => new Map(folders.map((f) => [f.relPath, f]));

/**
 * The folders that hold favorites, by relPath, so their alias and name can be shown: one request.
 * Pass `enabled` false while no favorites view is open.
 */
export function useFavoriteFolders(
  enabled: boolean,
  rootId: number | null,
): Map<string, ObsFolder> {
  const { data } = useQuery({
    queryKey: qk.observatory.favoriteFolders(rootId),
    queryFn: rootId === null ? skipToken : () => observatoryApi.favoriteFolders(rootId),
    enabled,
    select: toMap,
  });
  return data ?? EMPTY;
}

const EMPTY = new Map<string, ObsFolder>();
