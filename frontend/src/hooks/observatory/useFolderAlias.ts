import { useMutation, useQueryClient } from "@tanstack/react-query";
import { observatoryApi } from "@/lib/api";
import { invalidateObservatory } from "./invalidateObservatory";
import { useCurrentRoot } from "./useCurrentRoot";

/** Renames a folder in the current library only (null clears it); the disk name is untouched. */
export function useFolderAlias() {
  const qc = useQueryClient();
  const { rootId } = useCurrentRoot();
  return useMutation({
    mutationFn: ({ folder, name }: { folder: string; name: string | null }) => {
      if (rootId === null) throw new Error("No library is chosen");
      return observatoryApi.setAlias(folder, name, rootId);
    },
    onSuccess: () => invalidateObservatory(qc),
  });
}
