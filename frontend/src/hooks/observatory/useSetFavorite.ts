import { useMutation, useQueryClient } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import type { ObsEntry, ObsFolderView, ObsSearchResult } from "@/types/observatory";

type Vars = { relPath: string; on: boolean };

const flag = (list: ObsEntry[], { relPath, on }: Vars) =>
  list.map((e) => (e.relPath === relPath ? { ...e, favorite: on } : e));

/** What a cached observatory query looks like once the flag is flipped (or dropped from favorites). */
function patch(kind: unknown, data: unknown, vars: Vars, known: ObsEntry | undefined): unknown {
  if (kind === "folder") {
    const v = data as ObsFolderView;
    return { ...v, entries: flag(v.entries, vars) };
  }
  if (kind === "search") {
    const s = data as ObsSearchResult;
    return {
      ...s,
      video: flag(s.video, vars),
      image: flag(s.image, vars),
      audio: flag(s.audio, vars),
    };
  }
  if (kind === "favorites") {
    const list = data as ObsEntry[];
    if (!vars.on) return list.filter((e) => e.relPath !== vars.relPath);
    if (list.some((e) => e.relPath === vars.relPath) || !known) return list;
    return [...list, { ...known, favorite: true }];
  }
  return data;
}

/**
 * Stars or un-stars one file. The flag flips in every cached view at once and is put back if the
 * request fails; either way the observatory queries are refetched afterwards.
 */
export function useSetFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ relPath, on }: Vars) => observatoryApi.setFavorite(relPath, on),
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: qk.observatory.all() });
      const before = qc.getQueriesData({ queryKey: qk.observatory.all() });
      let known: ObsEntry | undefined;
      for (const [key, data] of before) {
        if (key[1] !== "folder" || !data) continue;
        known ??= (data as ObsFolderView).entries.find((e) => e.relPath === vars.relPath);
      }
      for (const [key, data] of before) {
        if (data !== undefined) qc.setQueryData(key, patch(key[1], data, vars, known));
      }
      return { before };
    },
    onError: (_err, _vars, ctx) => {
      for (const [key, data] of ctx?.before ?? []) qc.setQueryData(key, data);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.observatory.all() }),
  });
}
