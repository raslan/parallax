import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { Show } from "@/types/shows";

/** The change-folder flow: the base folder picked, what it would do, and the request. */
export function useShowFolderChange(showId: number, show: Show | undefined) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [baseDir, setBaseDir] = useState<string | null>(null);
  const [move, setMove] = useState(true);
  const preview = useQuery({
    queryKey: qk.showFolderChange(showId, baseDir ?? "", move),
    queryFn: () => api.changeShowFolder(showId, baseDir ?? "", move, true),
    enabled: open && baseDir !== null,
    // An earlier answer must never be what is confirmed.
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const change = useMutation({
    mutationFn: () => api.changeShowFolder(showId, baseDir ?? "", move),
    onSuccess: (done) => {
      setOpen(false);
      toast.success(done.started ? "Moving the show." : "The show uses the new folder now.");
      void qc.invalidateQueries({ queryKey: qk.shows() });
    },
  });
  return {
    start: () => {
      setBaseDir(null);
      setMove(true);
      setOpen(true);
    },
    dialog: {
      open,
      folder: show?.folder ?? "",
      baseDir,
      move,
      preview: preview.isFetching ? undefined : preview.data,
      previewError: preview.isError
        ? getErrorMessage(preview.error, "The folder could not be checked.")
        : null,
      pending: change.isPending,
      onBaseDir: setBaseDir,
      onMove: setMove,
      onCancel: () => setOpen(false),
      onConfirm: () => change.mutate(),
    },
  };
}
