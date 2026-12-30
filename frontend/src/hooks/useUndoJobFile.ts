import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useRestoreOriginal } from "@/hooks/useRestoreOriginal";
import { originalsApi } from "@/lib/api";
import { errorDetail } from "@/lib/api/client";
import { forgetFileJob } from "@/lib/jobFilesStore";
import type { FileJob } from "@/types/jobFile";
import type { OriginalsMedia } from "@/types/original";

/** Puts back the original a job kept of a file, as Restore on the Originals page does. */
export function useUndoJobFile(kind: OriginalsMedia) {
  const queryClient = useQueryClient();
  const restore = useRestoreOriginal(originalsApi.restore);
  return async (job: FileJob): Promise<void> => {
    try {
      const { entries } = await originalsApi.list(kind);
      const mine = entries.filter((e) => e.id !== null && e.original_path === job.path);
      const newest = mine.reduce<number | null>((max, e) => Math.max(max ?? 0, e.id ?? 0), null);
      if (newest === null) {
        toast.error("Its original is no longer there");
        return;
      }
      if (!(await restore(newest))) return;
      forgetFileJob(job);
      toast.success("The original is back");
    } catch (e) {
      toast.error(errorDetail(e, "Could not restore the original"));
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      void queryClient.invalidateQueries({ queryKey: ["originals"] });
    }
  };
}
