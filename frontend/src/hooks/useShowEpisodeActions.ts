import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";
import { useConfirm } from "@/hooks/useConfirm";
import type { ShowEpisode } from "@/types/shows";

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

  return {
    redownload: (e: ShowEpisode) => act.mutate({ kind: "redownload", id: e.id }),
    remove: async (e: ShowEpisode) => {
      const ok = await confirm({
        title: "Delete this video?",
        description: `${name(e)} is removed from the show's folder and will not come back on a later sync.`,
        confirmText: "Delete",
        destructive: true,
      });
      if (ok) act.mutate({ kind: "delete", id: e.id });
    },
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
