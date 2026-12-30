import { useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { endedJobIds, subscribeJobFiles } from "@/lib/jobFilesStore";
import { canRetryCpu } from "@/lib/retryCpu";
import type { Job } from "@/types/job";

const isActive = (j: Job) => j.status === "running" || j.status === "pending";

/**
 * The jobs a page starts, of one `type`. `queue` starts another, whatever is already going.
 * `failed` are those that went wrong during this visit, until dismissed or tried again.
 */
export function usePageJobs(type: string) {
  const queryClient = useQueryClient();
  const { data: jobs = [] } = useQuery({ queryKey: qk.jobs(), queryFn: () => api.getJobs() });
  const ended = useSyncExternalStore(subscribeJobFiles, endedJobIds);
  const [dismissed, setDismissed] = useState<ReadonlySet<number>>(new Set());
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: qk.jobs() });
  const dismiss = (id: number) => setDismissed((prev) => new Set([...prev, id]));

  /** True once the job is in the queue. */
  const queue = async (request: () => Promise<{ job_id: number }>): Promise<boolean> => {
    if (starting) return false;
    setStarting(true);
    setStartError(null);
    try {
      await request();
      await refresh();
      return true;
    } catch (e) {
      setStartError(getErrorMessage(e));
      return false;
    } finally {
      setStarting(false);
    }
  };

  return {
    queue,
    starting,
    startError,
    dismissStartError: () => setStartError(null),
    /** Some job is running or waiting, on this page or another. */
    anyActive: jobs.some(isActive),
    failed: jobs.filter(
      (j) =>
        j.type === type &&
        j.error &&
        ended.includes(j.id) &&
        !dismissed.has(j.id) &&
        // Stopping a job is not something going wrong with it.
        (j.status !== "cancelled" || canRetryCpu(j)),
    ),
    dismiss,
    onRetried: (id: number) => {
      dismiss(id);
      void refresh();
    },
  };
}
