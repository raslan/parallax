import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useJobPoll } from "@/hooks/useJobPoll";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { Scope } from "@/lib/libraryScope";

/**
 * Runs the pHash measurement for the open folder of one library: the folder alone, the folder and
 * below, or the whole library, as the browse scope says. Rows refresh when the job ends.
 */
export function useScanMissing(
  libraries: { kind: string; id: number }[] | undefined,
  folder: string,
  scope: Scope,
) {
  const libraryId = libraries?.find((l) => l.kind === "video")?.id ?? null;
  const queryClient = useQueryClient();
  const poll = useJobPoll({
    onTerminal: (job) => {
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      if (job.status === "failed" && job.error) toast.error(job.error);
    },
  });

  const scan = useCallback(async () => {
    if (libraryId === null) return;
    try {
      const opts = scope === "all" ? {} : { folder, recurse: scope === "recurse" };
      poll.start((await api.triggerPhashScan(libraryId, opts)).job_id);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  }, [libraryId, folder, scope, poll]);

  return { scan, running: poll.status === "pending" || poll.status === "running" };
}
