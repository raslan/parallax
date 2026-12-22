import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, qk } from "@/lib/api";
import { useConfirm } from "@/hooks/useConfirm";
import { getErrorMessage } from "@/lib/api/client";
import { favoriteWarning } from "@/lib/favoriteWarning";
import type { ShowEpisode } from "@/types/shows";

type BulkKind = "forget" | "delete" | "redownload";

/** Delete, Download again and Forget for one show's episode rows; the first and last confirm. */
export function useShowEpisodeActions(showId: number) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const act = useMutation({
    mutationFn: async ({ kind, id }: { kind: "delete" | "redownload" | "forget"; id: number }) => {
      if (kind === "delete") await api.deleteShowVideo(showId, id);
      else if (kind === "redownload") await api.redownloadShowVideo(showId, id);
      else await api.forgetShowVideo(showId, id);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.shows() }),
  });
  const name = (e: ShowEpisode) => e.title || "This video";
  const many = useMutation({
    mutationFn: async ({ kind, rows }: { kind: BulkKind; rows: ShowEpisode[] }) => {
      const r = await api.bulkShowVideos(
        showId,
        kind,
        rows.map((e) => e.id),
      );
      if (r.skipped.length > 0) toast.warning(`Done ${r.done.length} of ${rows.length}.`);
      return r;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.shows() }),
  });
  const bulk = async (kind: BulkKind, rows: ShowEpisode[]) => {
    try {
      await many.mutateAsync({ kind, rows });
      return true;
    } catch {
      return false;
    }
  };
  const n = (rows: ShowEpisode[]) => (rows.length === 1 ? "1 video" : `${rows.length} videos`);
  const deleting = useRef(false);
  /** One delete at a time, from the click until its request settles. */
  const once = async (run: () => Promise<boolean>) => {
    if (deleting.current) return false;
    deleting.current = true;
    try {
      return await run();
    } finally {
      deleting.current = false;
    }
  };
  const confirmDelete = async (title: string, ask: string, rows: ShowEpisode[]) => {
    let warning: string | null;
    try {
      warning = await favoriteWarning(rows.flatMap((e) => (e.path ? [e.path] : [])));
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not check Observatory favorites"));
      return false;
    }
    return confirm({
      title,
      description: warning ? `${ask} ${warning}` : ask,
      confirmText: "Delete",
      destructive: true,
    });
  };

  return {
    busy: many.isPending,
    redownloadMany: (rows: ShowEpisode[]) => bulk("redownload", rows),
    removeMany: (rows: ShowEpisode[]) =>
      once(async () => {
        const ok = await confirmDelete(
          `Delete ${n(rows)}?`,
          "Their files are removed from the show's folder and will not come back on a later sync.",
          rows,
        );
        return ok && bulk("delete", rows);
      }),
    forgetMany: async (rows: ShowEpisode[]) => {
      const ok = await confirm({
        title: `Forget ${n(rows)}?`,
        description:
          "They are dropped from the show's records. A later sync fetches them again as new videos.",
        confirmText: "Forget",
        destructive: true,
      });
      return ok && bulk("forget", rows);
    },
    redownload: (e: ShowEpisode) => act.mutate({ kind: "redownload", id: e.id }),
    remove: (row: ShowEpisode) =>
      once(async () => {
        const ok = await confirmDelete(
          "Delete this video?",
          `${name(row)} is removed from the show's folder and will not come back on a later sync.`,
          [row],
        );
        if (!ok) return false;
        try {
          await act.mutateAsync({ kind: "delete", id: row.id });
          return true;
        } catch {
          // Already toasted by the mutation cache.
          return false;
        }
      }),
    forget: async (e: ShowEpisode) => {
      const ok = await confirm({
        title: "Forget this video?",
        description: `${name(e)} is dropped from the show's records. A later sync fetches it again as a new video.`,
        confirmText: "Forget",
        destructive: true,
      });
      if (ok) act.mutate({ kind: "forget", id: e.id });
    },
  };
}
