import { ReorderBoard } from "@/components/shows/ReorderBoard";
import { ReorderSummaryDialog } from "@/components/shows/ReorderSummaryDialog";
import type { useShowReorder } from "@/hooks/useShowReorder";
import type { ShowEpisode } from "@/types/shows";

/** The staged order board with the summary that confirms it. */
export function ReorderPanel({
  reorder,
  episodes,
  syncing,
}: {
  reorder: ReturnType<typeof useShowReorder>;
  episodes: ShowEpisode[];
  syncing: boolean;
}) {
  return (
    <>
      <ReorderBoard
        layout={reorder.layout}
        episodes={episodes.filter((e) => e.season != null)}
        origin={reorder.origin}
        changes={reorder.changes}
        stale={reorder.stale}
        busy={reorder.busy || syncing}
        onDrop={reorder.drop}
        onSave={reorder.review}
        onDiscard={reorder.discard}
      />
      {reorder.summary && (
        <ReorderSummaryDialog
          summary={reorder.summary}
          busy={reorder.busy}
          onConfirm={reorder.confirm}
          onCancel={reorder.cancelSummary}
        />
      )}
    </>
  );
}
