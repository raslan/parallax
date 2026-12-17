import { ToolbarSearch } from "@/components/DataToolbar";
import {
  EpisodeTable,
  type EpisodeMoves,
  type EpisodeSelection,
} from "@/components/shows/EpisodeTable";
import { ReorderPanel } from "@/components/shows/ReorderPanel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { useShowReorder } from "@/hooks/useShowReorder";
import type { ShowEpisode } from "@/types/shows";

/** The episode list with its search and the Reorder mode that replaces it while staging. */
export function ShowEpisodes({
  all,
  listed,
  loading,
  syncing,
  query,
  onQuery,
  reorder,
  actions,
  moves,
  selection,
}: {
  all: ShowEpisode[];
  listed: ShowEpisode[];
  loading: boolean;
  syncing: boolean;
  query: string;
  onQuery: (q: string) => void;
  reorder: ReturnType<typeof useShowReorder>;
  actions: {
    onDelete: (e: ShowEpisode) => void;
    onRedownload: (e: ShowEpisode) => void;
    onForget: (e: ShowEpisode) => void;
  };
  moves: EpisodeMoves;
  selection: EpisodeSelection;
}) {
  const staging = reorder.active;
  return (
    <section aria-label="Episodes" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
          Episodes
        </p>
        {!staging && (
          <div className="flex flex-wrap items-center gap-2">
            {listed.some((e) => e.state === "filed") && (
              <Button
                variant="outline"
                size="sm"
                disabled={syncing}
                onClick={reorder.enter}
                className="pointer-coarse:h-11"
              >
                Reorder
              </Button>
            )}
            {listed.length > 0 && (
              <ToolbarSearch
                value={query}
                onChange={onQuery}
                placeholder="Search episodes…"
                className="w-full sm:w-64"
              />
            )}
          </div>
        )}
      </div>
      {staging ? (
        <ReorderPanel reorder={reorder} episodes={all} syncing={syncing} />
      ) : loading ? (
        <Skeleton className="h-24 w-full" />
      ) : listed.length === 0 ? (
        <p className="rounded-md border border-dashed border-border bg-px-surface p-4 text-sm text-muted-foreground">
          No episodes yet.
        </p>
      ) : (
        <EpisodeTable
          episodes={listed}
          query={query}
          {...actions}
          moves={moves}
          selection={selection}
        />
      )}
    </section>
  );
}
