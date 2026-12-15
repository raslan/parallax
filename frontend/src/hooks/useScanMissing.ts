import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useJobPoll } from "@/hooks/useJobPoll";
import { imageApi } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { ScopeOptions } from "@/lib/api/scopeQuery";
import { scopeOptions, type Scope } from "@/lib/libraryScope";
import type { CatalogueKind } from "@/types/catalogue";

const JOBS = {
  "image-detections": { kind: "image", run: (id, opts) => imageApi.scanContent(id, opts) },
} satisfies Record<
  string,
  { kind: CatalogueKind; run: (id: number, opts: ScopeOptions) => Promise<{ job_id: number }> }
>;

/**
 * Runs one measurement for the open folder of one library: the folder alone, the folder and
 * below, or the whole library, as the browse scope says. Rows refresh when the job ends.
 */
export function useScanMissing(
  job: keyof typeof JOBS,
  libraries: { kind: string; id: number }[] | undefined,
  folder: string,
  scope: Scope,
) {
  const { kind, run } = JOBS[job];
  const libraryId = libraries?.find((l) => l.kind === kind)?.id ?? null;
  const queryClient = useQueryClient();
  const poll = useJobPoll({
    onTerminal: (done) => {
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      if (done.status === "failed" && done.error) toast.error(done.error);
    },
  });

  const scan = useCallback(async () => {
    if (libraryId === null) return;
    try {
      poll.start((await run(libraryId, scopeOptions(scope, folder))).job_id);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  }, [libraryId, folder, scope, poll, run]);

  return { scan, running: poll.status === "pending" || poll.status === "running" };
}
