import { useMemo } from "react";
import { skipToken, useQueries } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import type { ObsFolder } from "@/types/observatory";

const needsColor = (folders: ObsFolder[]) =>
  folders.filter((f) => f.cover !== null && !f.coverPicked && f.color === null);

const colors = (results: { data?: string | null }[]) => results.map((r) => r.data ?? null);

/**
 * The glow colour of folders whose cover the server chose itself (a picked cover brings its own),
 * read one by one and kept until the cover changes. Returns the folders with `color` filled in.
 */
export function useCoverColors(folders: ObsFolder[], rootId: number | null): ObsFolder[] {
  const found = useQueries({
    queries: needsColor(folders).map((f) => ({
      queryKey: qk.observatory.coverColor(rootId ?? 0, f.relPath, f.cover ?? ""),
      queryFn:
        rootId === null || f.cover === null
          ? skipToken
          : () =>
              observatoryApi.coverColor(f.relPath, f.cover as string, rootId).then((r) => r.color),
      staleTime: Infinity,
      retry: false,
    })),
    combine: colors,
  });
  return useMemo(() => {
    const byPath = new Map(needsColor(folders).map((f, i) => [f.relPath, found[i] ?? null]));
    return folders.map((f) => ({ ...f, color: byPath.get(f.relPath) ?? f.color }));
  }, [folders, found]);
}
