import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import { useLiveClips } from "@/hooks/useLiveClips";
import { imageApi, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { sumSizeOf } from "@/lib/format";
import { liveClipAsk } from "@/lib/liveClips";
import { quarantineAsk } from "@/lib/quarantineAsk";
import type { ImageFile } from "@/types/image";

/**
 * Moves images to `_quarantine/` after one confirmation, which names the Live Photo clips going
 * with them. The rows leave the screen at once.
 */
export function useQuarantineImages(items: ImageFile[]) {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [quarantining, setQuarantining] = useState(false);
  const { clips, ready } = useLiveClips(items.filter((i) => i.live_clip).map((i) => i.id));

  async function quarantine(ids: ReadonlySet<number>) {
    if (ids.size === 0) return;
    const note = liveClipAsk([...ids], clips, ready);
    if (!(await confirm(quarantineAsk(ids.size, sumSizeOf(items, ids), note)))) return;
    setQuarantining(true);
    try {
      await imageApi.quarantineBulk([...ids]);
      // The rows leave the screen now; the refetch below only confirms it.
      queryClient.setQueriesData<{ id: number; kind: string }[]>(
        { queryKey: ["catalogue"] },
        (rows) => rows?.filter((r) => !(r.kind === "image" && ids.has(r.id))),
      );
    } catch (e) {
      toast.error(getErrorMessage(e, "Quarantine failed"));
    } finally {
      setQuarantining(false);
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      void queryClient.invalidateQueries({ queryKey: qk.images() });
      void queryClient.invalidateQueries({ queryKey: qk.imageLibraries() });
    }
  }

  return { quarantining, quarantine };
}
