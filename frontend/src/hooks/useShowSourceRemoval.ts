import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useShowFavoriteWarning } from "@/hooks/useShowFavoriteWarning";
import { api, qk } from "@/lib/api";
import type { ShowSource } from "@/types/shows";

/** The remove-source flow: which source is being removed, its delete preview, and the request. */
export function useShowSourceRemoval(showId: number, onSettled: () => void) {
  const [removing, setRemoving] = useState<ShowSource | null>(null);
  const preview = useQuery({
    queryKey: qk.showSourceRemoval(showId, removing?.id ?? 0),
    queryFn: () => api.showSourceRemovalPreview(showId, removing?.id ?? 0),
    enabled: removing !== null,
    gcTime: 0,
    retry: false,
  });
  const stars = useShowFavoriteWarning(showId, removing !== null, removing?.id);
  const remove = useMutation({
    mutationFn: (v: { sourceId: number; deleteVideos: boolean }) =>
      api.deleteShowSource(showId, v.sourceId, v.deleteVideos),
    onSettled,
  });
  const confirm = (deleteVideos: boolean) => {
    if (removing) remove.mutate({ sourceId: removing.id, deleteVideos });
    setRemoving(null);
  };
  return {
    start: setRemoving,
    dialog: {
      source: removing,
      preview: preview.data,
      previewFailed: preview.isError,
      ...stars,
      onCancel: () => setRemoving(null),
      onConfirm: confirm,
    },
  };
}
