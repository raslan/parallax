import { useMutation, useQueryClient } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

/** Renames a folder in the Observatory only (null clears it); the disk name is untouched. */
export function useFolderAlias() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ folder, name }: { folder: string; name: string | null }) =>
      observatoryApi.setAlias(folder, name),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.observatory.all() }),
  });
}
