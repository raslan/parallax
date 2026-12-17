import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, qk } from "@/lib/api";
import { useConfirm } from "@/hooks/useConfirm";
import { cutSummary, moveSummary } from "@/lib/showMove";
import type { EpisodeMoves } from "@/components/shows/EpisodeTable";
import type { ShowEpisode, ShowMoveResult } from "@/types/shows";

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
  const send = (r: Request, dryRun: boolean) =>
    "cutAt" in r
      ? api.cutShowSeason(showId, r.cutAt, dryRun)
      : api.moveShowVideos(showId, r.ids, r.target, dryRun);
  const preview = useMutation({ mutationFn: (r: Request) => send(r, true) });
  const run = useMutation({
    mutationFn: (r: Request) => send(r, false),
    onSuccess: (r) => toast.success(`Moved ${r.moved} to Season ${r.season}.`),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.shows() }),
  });
  const go = async (
    r: Request,
    describe: (p: ShowMoveResult) => string,
    title: string,
    confirmText: string,
  ) => {
    try {
      const plan = await preview.mutateAsync(r);
      if (!(await confirm({ title, description: describe(plan), confirmText }))) return false;
      await run.mutateAsync(r);
      return true;
    } catch {
      return false;
    }
  };
  const seasons = [...new Set(all.map((e) => e.season).filter((s): s is number => s != null))].sort(
    (a, b) => a - b,
  );
  const moveRows = (rows: ShowEpisode[], target: number | null) =>
    go(
      { ids: rows.map((e) => e.id), target },
      (p) => moveSummary(p, target),
      target == null ? "Move to a new season?" : `Move to Season ${target}?`,
      "Move",
    );
  const cut = (e: ShowEpisode) =>
    go(
      { cutAt: e.id },
      (p) => cutSummary(p, e.title),
      "Start a new season here?",
      "Start new season",
    );
  const moves: EpisodeMoves = {
    seasons,
    onMove: (rows, target) => void moveRows(rows, target),
    onCut: (e) => void cut(e),
  };
  return { seasons, busy: run.isPending || preview.isPending || otherBusy, moveRows, moves };
}
