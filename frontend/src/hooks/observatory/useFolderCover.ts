import { useMutation, useQueryClient } from "@tanstack/react-query";
import { observatoryApi } from "@/lib/api";
import { invalidateObservatory } from "./invalidateObservatory";

/** Picks the entry shown as a folder's cover (null goes back to the automatic one). */
export function useFolderCover() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      folder,
      relPath,
      rootId,
    }: {
      folder: string;
      relPath: string | null;
      rootId?: number;
    }) => observatoryApi.setCover(folder, relPath, rootId),
    onSuccess: () => invalidateObservatory(qc),
  });
}
