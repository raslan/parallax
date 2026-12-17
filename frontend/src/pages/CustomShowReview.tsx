import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import { api, qk } from "@/lib/api";
import { getErrorMessage, httpStatus } from "@/lib/api/client";
import { PageTitle } from "@/components/PageTitle";
import {
  ReviewBulkButton,
  ReviewList,
  ReviewSearch,
  type ReviewEdit,
} from "@/components/shows/ReviewList";
import { Skeleton } from "@/components/ui/skeleton";
import { useConfirm } from "@/hooks/useConfirm";
import type { ShowEpisode } from "@/types/shows";

const typed = (text: string | undefined): number | undefined => {
  const n = Number.parseInt(text ?? "", 10);
  return Number.isNaN(n) ? undefined : n;
};

function numbersFor(v: ShowEpisode, edit: ReviewEdit | undefined) {
  if (!edit) return {};
  return {
    season: typed(edit.season ?? String(v.season ?? "")),
    episode: typed(edit.episode ?? String(v.episode ?? "")),
  };
}

/** Edited videos go one by one with their numbers, the rest in one call. */
async function approveBatch(
  showId: number,
  shown: ShowEpisode[],
  edits: Readonly<Record<number, ReviewEdit>>,
) {
  const filed: number[] = [];
  let approved = 0;
  let failed = 0;
  for (const v of shown.filter((x) => edits[x.id])) {
    try {
      await api.approveShowVideo(showId, v.id, numbersFor(v, edits[v.id]));
      filed.push(v.id);
      approved += 1;
    } catch {
      failed += 1;
    }
  }
  const rest = shown.filter((x) => !edits[x.id]).map((x) => x.id);
  if (rest.length > 0) {
    try {
      const result = await api.approveAllShowVideos(showId, rest);
      approved += result.approved;
      failed += result.skipped.length;
    } catch {
      failed += rest.length;
    }
  }
  return { filed, approved, failed, total: shown.length };
}

export function CustomShowReview() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [query, setQuery] = useState("");
  const [edits, setEdits] = useState<Record<number, ReviewEdit>>({});
  const enabled = Number.isInteger(id);

  const show = useQuery({ queryKey: qk.show(id), queryFn: () => api.getShow(id), enabled });
  const episodes = useQuery({
    queryKey: qk.showEpisodes(id),
    queryFn: () => api.listShowEpisodes(id),
    enabled,
  });

  const held = (episodes.data ?? []).filter((e) => e.state === "held");
  const sourceTitles = new Map((show.data?.sources ?? []).map((s) => [s.id, s.title]));
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? held.filter((v) =>
        [v.title, v.uploader ?? "", sourceTitles.get(v.source_id ?? -1) ?? ""].some((t) =>
          t.toLowerCase().includes(needle),
        ),
      )
    : held;

  const forget = (ids: number[]) =>
    setEdits((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !ids.includes(+k))));
  const refresh = () => void qc.invalidateQueries({ queryKey: qk.shows() });

  const approve = useMutation({
    mutationFn: (v: ShowEpisode) => api.approveShowVideo(id, v.id, numbersFor(v, edits[v.id])),
    onSuccess: (_, v) => forget([v.id]),
    onSettled: refresh,
  });
  const reject = useMutation({
    mutationFn: (v: ShowEpisode) => api.rejectShowVideo(id, v.id),
    onSuccess: (_, v) => forget([v.id]),
    onSettled: refresh,
  });
  const approveShown = useMutation({
    mutationFn: () => approveBatch(id, shown, edits),
    onSuccess: (r) => {
      forget(r.filed);
      if (r.failed > 0) {
        toast.warning(`Approved ${r.approved} of ${r.total}. ${r.failed} could not be filed.`);
      }
    },
    onSettled: refresh,
  });
  const busy = approve.isPending || reject.isPending || approveShown.isPending;

  const rejectVideo = async (v: ShowEpisode) => {
    const ok = await confirm({
      title: "Reject this video?",
      description: `${v.title || "This video"} is deleted from disk and never downloaded again.`,
      confirmText: "Reject",
      destructive: true,
    });
    if (ok) reject.mutate(v);
  };

  const back = (
    <Link
      to={`/custom-shows/${id}`}
      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground pointer-coarse:min-h-11"
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      <span className="break-all">{show.data?.name ?? "Show"}</span>
    </Link>
  );

  if (show.isError) {
    return (
      <div className="space-y-4 p-4 md:p-8">
        {back}
        <p className="text-sm text-muted-foreground">
          {httpStatus(show.error) === 404
            ? "This show no longer exists."
            : getErrorMessage(show.error, "The show could not be loaded.")}
        </p>
      </div>
    );
  }

  const bulk = (
    <ReviewBulkButton
      filtered={needle !== ""}
      count={needle ? shown.length : held.length}
      disabled={busy || shown.length === 0}
      onClick={() => approveShown.mutate()}
    />
  );

  return (
    <div className="min-w-0 space-y-6 p-4 md:p-8">
      <div className="min-w-0 space-y-2">
        {back}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 max-sm:basis-full">
            <PageTitle>Review</PageTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Check each video, set its season and episode, then approve it.
            </p>
          </div>
          {held.length > 0 && <div className="max-sm:w-full">{bulk}</div>}
        </div>
      </div>

      {episodes.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : held.length === 0 ? (
        <p className="rounded-md border border-dashed border-border bg-px-surface p-4 text-sm text-muted-foreground">
          Nothing is waiting for review.
        </p>
      ) : (
        <>
          <ReviewSearch query={query} onQuery={setQuery} shown={shown.length} total={held.length} />
          {needle && shown.length === 0 && (
            <p className="text-sm text-muted-foreground">No held video matches that search.</p>
          )}
          <ReviewList
            videos={shown}
            sourceTitles={sourceTitles}
            edits={edits}
            onEdit={(vid, field, value) =>
              setEdits((prev) => ({ ...prev, [vid]: { ...prev[vid], [field]: value } }))
            }
            onApprove={(v) => approve.mutate(v)}
            onReject={(v) => void rejectVideo(v)}
            busy={busy}
          />
        </>
      )}
    </div>
  );
}
