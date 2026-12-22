import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useShowFavoriteWarning } from "@/hooks/useShowFavoriteWarning";
import { api, qk } from "@/lib/api";
import type { Show } from "@/types/shows";

/** The delete-show flow: the dialog's open state, its file preview, and the request. */
export function useShowDeletion(showId: number, show: Show | undefined) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const name = show?.name ?? "this show";
  const preview = useQuery({
    queryKey: qk.showRemoval(showId),
    queryFn: () => api.showRemovalPreview(showId),
    enabled: open,
    gcTime: 0,
    retry: false,
  });
  const stars = useShowFavoriteWarning(showId, open);
  const remove = useMutation({
    mutationFn: (deleteFiles: boolean) => api.deleteShow(showId, deleteFiles),
    onSuccess: (_, deleteFiles) => {
      qc.removeQueries({ queryKey: qk.show(showId) });
      void qc.invalidateQueries({ queryKey: qk.shows() });
      toast.success(deleteFiles ? `Deleted ${name} and its files.` : `Deleted ${name}.`);
      void navigate("/custom-shows");
    },
    onSettled: () => setOpen(false),
  });
  return {
    start: () => setOpen(true),
    dialog: {
      open,
      name,
      preview: preview.data,
      previewFailed: preview.isError,
      ...stars,
      pending: remove.isPending,
      onCancel: () => setOpen(false),
      onConfirm: (deleteFiles: boolean) => remove.mutate(deleteFiles),
    },
  };
}
