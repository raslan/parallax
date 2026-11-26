import { useMutation, useQueryClient } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";

/** Picks the entry shown as a folder's cover (null goes back to the automatic one). */
export function useFolderCover() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ folder, relPath }: { folder: string; relPath: string | null }) =>
      observatoryApi.setCover(folder, relPath),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.observatory.all() }),
  });
}
