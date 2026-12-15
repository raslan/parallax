import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import { useLiveClips } from "@/hooks/useLiveClips";
import { imageApi, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { describeSelection, sumSizeOf } from "@/lib/format";
import { liveClipAsk } from "@/lib/liveClips";
import type { ImageFile } from "@/types/image";

/**
 * Moves images to their library's `_originals/` after one confirmation, which names the Live
 * Photo clips going with them. The rows leave the screen at once.
 */
export function useDeleteImageFiles(items: ImageFile[]) {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [deleting, setDeleting] = useState(false);
  const { clips, ready } = useLiveClips(items.filter((i) => i.live_clip).map((i) => i.id));

  async function deleteFiles(ids: ReadonlySet<number>) {
    if (ids.size === 0) return;
    const note = liveClipAsk([...ids], clips, ready);
    const ask = `Move ${describeSelection(ids.size, "image", sumSizeOf(items, ids))} to _originals/ and remove from library?`;
    const ok = await confirm({
      title: "Move to originals?",
      description: note ? `${ask} ${note} You can restore both from Originals.` : ask,
      confirmText: "Move",
      destructive: true,
    });
    if (!ok) return;
    setDeleting(true);
    try {
      await imageApi.deleteFiles([...ids]);
      // The rows leave the screen now; the refetch below only confirms it.
      queryClient.setQueriesData<{ id: number; kind: string }[]>(
        { queryKey: ["catalogue"] },
        (rows) => rows?.filter((r) => !(r.kind === "image" && ids.has(r.id))),
      );
    } catch (e) {
      toast.error(getErrorMessage(e, "Delete failed"));
    } finally {
      setDeleting(false);
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      void queryClient.invalidateQueries({ queryKey: qk.images() });
      void queryClient.invalidateQueries({ queryKey: qk.imageLibraries() });
    }
  }

  return { deleting, deleteFiles };
}
