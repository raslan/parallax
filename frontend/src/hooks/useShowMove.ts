import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, qk } from "@/lib/api";
import { useConfirm } from "@/hooks/useConfirm";
import { cutSummary, moveSummary } from "@/lib/showMove";
import type { EpisodeMoves } from "@/components/shows/EpisodeTable";
import type { ShowEpisode } from "@/types/shows";

type Request = { cutAt: number } | { ids: number[]; target: number | null };

/** Move to a new or existing season, and start a new season at an episode; each confirms first. */
export function useShowMove(
  showId: number,
  episodes: ShowEpisode[] | undefined,
  otherBusy = false,
) {
  const all = episodes ?? [];
  const qc = useQueryClient();
  const confirm = useConfirm();
  const run = useMutation({
    mutationFn: (r: Request) =>
      "cutAt" in r
        ? api.cutShowSeason(showId, r.cutAt)
        : api.moveShowVideos(showId, r.ids, r.target),
    onSuccess: (r) => toast.success(`Moved ${r.moved} to Season ${r.season}.`),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.shows() }),
  });
  const go = async (r: Request) => {
    try {
      await run.mutateAsync(r);
      return true;
    } catch {
      return false;
    }
  };
  const seasons = [...new Set(all.map((e) => e.season).filter((s): s is number => s != null))].sort(
    (a, b) => a - b,
  );
  const moveRows = async (rows: ShowEpisode[], target: number | null) => {
    const ok = await confirm({
      title: target == null ? "Move to a new season?" : `Move to Season ${target}?`,
      description: moveSummary(rows, all, target),
      confirmText: "Move",
    });
    return ok && go({ ids: rows.map((e) => e.id), target });
  };
  const cut = async (e: ShowEpisode) => {
    const ok = await confirm({
      title: "Start a new season here?",
      description: cutSummary(e, all),
      confirmText: "Start new season",
    });
    return ok && go({ cutAt: e.id });
  };
  const moves: EpisodeMoves = {
    seasons,
    onMove: (rows, target) => void moveRows(rows, target),
    onCut: (e) => void cut(e),
  };
  return { seasons, busy: run.isPending || otherBusy, moveRows, moves };
}
