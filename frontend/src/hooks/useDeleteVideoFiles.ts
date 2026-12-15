import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import { api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { describeSelection, sumSizeOf } from "@/lib/format";
import type { VideoFile } from "@/types/file";

/**
 * Moves the picked video files to their library's `_originals/` after one confirmation. The
 * server takes one library at a time, so a pick that spans libraries goes in one call each.
 */
export function useDeleteVideoFiles(
  items: VideoFile[],
  picked: ReadonlySet<number>,
  onDone: () => void,
) {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [deleting, setDeleting] = useState(false);

  async function deletePicked() {
    if (picked.size === 0) return;
    const ok = await confirm({
      title: "Move to originals?",
      description: `Move ${describeSelection(picked.size, "file", sumSizeOf(items, picked))} to _originals/ and remove from library?`,
      confirmText: "Move",
      destructive: true,
    });
    if (!ok) return;
    const byLibrary = new Map<number, number[]>();
    for (const f of items) {
      if (picked.has(f.id))
        byLibrary.set(f.library_id, [...(byLibrary.get(f.library_id) ?? []), f.id]);
    }
    setDeleting(true);
    try {
      for (const [libraryId, ids] of byLibrary) {
        await api.deleteCleanupFiles(libraryId, ids);
        // The rows leave the screen now; the refetch below only confirms it.
        const gone = new Set(ids);
        queryClient.setQueriesData<{ id: number }[]>({ queryKey: ["catalogue"] }, (rows) =>
          rows?.filter((r) => !gone.has(r.id)),
        );
      }
      onDone();
    } catch (e) {
      toast.error(getErrorMessage(e, "Delete failed"));
    } finally {
      setDeleting(false);
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      void queryClient.invalidateQueries({ queryKey: qk.libraries() });
    }
  }

  return { deleting, deletePicked };
}
