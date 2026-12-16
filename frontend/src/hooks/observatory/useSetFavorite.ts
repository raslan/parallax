import { useMutation, useQueryClient } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import type { ObsUserData } from "@/types/observatory";
import { invalidateObservatory } from "./invalidateObservatory";
import { useCurrentRoot } from "./useCurrentRoot";

type Vars = { relPath: string; on: boolean };

/** `data` with one file starred or un-starred, a new star first (newest first, like the server). */
function flagged(data: ObsUserData, { relPath, on }: Vars): ObsUserData {
  const rest = data.favorites.filter((f) => f.path !== relPath);
  if (!on) return { ...data, favorites: rest };
  const at = data.favorites.find((f) => f.path === relPath)?.createdAt;
  return { ...data, favorites: [{ path: relPath, createdAt: at ?? "" }, ...rest] };
}

/**
 * Stars or un-stars one file of the current library. Every view is built from your choices, so
 * flipping the one cached copy flips them all at once; it is put back if the request fails, and
 * either way the choices are read again afterwards.
 */
export function useSetFavorite() {
  const qc = useQueryClient();
  const { rootId } = useCurrentRoot();
  return useMutation({
    mutationFn: ({ relPath, on }: Vars) => {
      if (rootId === null) throw new Error("No library is chosen");
      return observatoryApi.setFavorite(relPath, on, rootId);
    },
    onMutate: async (vars) => {
      const key = qk.observatory.data(rootId);
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<ObsUserData>(key);
      if (before) qc.setQueryData(key, flagged(before, vars));
      return { key, before };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.before) qc.setQueryData(ctx.key, ctx.before);
    },
    onSettled: () => invalidateObservatory(qc),
  });
}
