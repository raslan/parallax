import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, qk } from "@/lib/api";
import type { Show, ShowEpisode } from "@/types/shows";

/** The sources that split seasons at chosen videos, and the action that picks or clears one. */
export function useShowCutPoints(showId: number, show: Show | undefined) {
  const qc = useQueryClient();
  const cutSources = new Map(
    (show?.sources ?? [])
      .filter((s) => s.season_rule === "cuts")
      .map((s) => [s.id, s.cut_points] as const),
  );
  const setCut = useMutation({
    mutationFn: ({ e, add }: { e: ShowEpisode; add: boolean }) =>
      api.setShowCutPoint(showId, e.source_id ?? 0, e.video_id, add),
    onSuccess: (_s, { add }) => {
      toast.success(
        add
          ? "A new season starts at this video. Only videos filed from now on use it."
          : "That video no longer starts a season.",
      );
      void qc.invalidateQueries({ queryKey: qk.show(showId) });
    },
  });
  return { cutSources, onCut: (e: ShowEpisode, add: boolean) => setCut.mutate({ e, add }) };
}
