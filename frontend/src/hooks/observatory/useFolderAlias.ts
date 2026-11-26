import { useMutation, useQueryClient } from "@tanstack/react-query";
import { observatoryApi } from "@/lib/api";
import { invalidateObservatory } from "./invalidateObservatory";

/** Renames a folder in the Observatory only (null clears it); the disk name is untouched. */
export function useFolderAlias() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      folder,
      name,
      rootId,
    }: {
      folder: string;
      name: string | null;
      rootId?: number;
    }) => observatoryApi.setAlias(folder, name, rootId),
    onSuccess: () => invalidateObservatory(qc),
  });
}
