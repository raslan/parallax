import { useMutation, useQueryClient } from "@tanstack/react-query";
import { observatoryApi } from "@/lib/api";
import { invalidateObservatory } from "./invalidateObservatory";
import { useCurrentRoot } from "./useCurrentRoot";

/** Picks the entry shown as a folder's cover in the current library (null goes back to the automatic one). */
export function useFolderCover() {
  const qc = useQueryClient();
  const { rootId } = useCurrentRoot();
  return useMutation({
    mutationFn: ({ folder, relPath }: { folder: string; relPath: string | null }) => {
      if (rootId === null) throw new Error("No library is chosen");
      return observatoryApi.setCover(folder, relPath, rootId);
    },
    onSuccess: () => invalidateObservatory(qc),
  });
}
