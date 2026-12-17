import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, qk } from "@/lib/api";
import { dropVideo, stagedChanges, startLayout, toPayload, type Column } from "@/lib/showReorder";
import type { ShowEpisode, ShowReorderResult } from "@/types/shows";

/** The staged order: nothing reaches the server until the summary is confirmed. */
export function useShowReorder(showId: number, episodes: ShowEpisode[] | undefined) {
  const qc = useQueryClient();
  const [state, setState] = useState<{ start: Column[]; layout: Column[] } | null>(null);
  const [summary, setSummary] = useState<ShowReorderResult | null>(null);
  const preview = useMutation({
    mutationFn: (layout: Column[]) => api.reorderShow(showId, toPayload(layout), { dryRun: true }),
    onSuccess: setSummary,
  });
  const save = useMutation({
    mutationFn: (v: { layout: Column[]; remove: number[] }) =>
      api.reorderShow(showId, toPayload(v.layout), { removeSeasons: v.remove }),
    onSuccess: (r) => {
      toast.success(`Order saved. ${r.changed} renamed.`);
      setSummary(null);
      setState(null);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.shows() }),
  });
  const start = state ? state.start : [];
  const origin = new Map<number, string>(
    start.flatMap((c) => c.ids.map((id) => [id, c.key] as const)),
  );
  return {
    active: state != null,
    layout: state?.layout ?? [],
    origin,
    changes: state ? stagedChanges(state.start, state.layout) : 0,
    busy: preview.isPending || save.isPending,
    summary,
    enter: () => {
      const layout = startLayout(episodes ?? []);
      setState({ start: layout, layout });
    },
    discard: () => {
      setSummary(null);
      setState(null);
    },
    drop: (activeId: number, overId: number | string) =>
      setState((s) => s && { ...s, layout: dropVideo(s.layout, activeId, overId) }),
    review: () => state && preview.mutate(state.layout),
    cancelSummary: () => setSummary(null),
    confirm: (remove: number[]) => state && save.mutate({ layout: state.layout, remove }),
  };
}
