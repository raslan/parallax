import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useJobPoll } from "@/hooks/useJobPoll";
import { api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { Job } from "@/types/job";

/**
 * The one bulk job of a Compress, Toolbox or Upscale page: a run of `type` already going is
 * picked up on load, `launch` starts one, and the result feeds `CompressProgress`.
 */
export function useBulkJob(type: string, onTerminal: (job: Job) => void) {
  const poll = useJobPoll({ onTerminal });
  const { resume } = poll;
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const { data: allJobs } = useQuery({
    queryKey: qk.jobs(),
    queryFn: () => api.getJobs(100),
    refetchOnMount: "always",
  });
  useEffect(() => {
    if (allJobs) resume(allJobs, (j) => j.type === type);
  }, [allJobs, resume, type]);

  /** For a page whose start is not a mutation of its own: shows the failure in the banner. */
  async function launch(request: () => Promise<{ job_id: number }>) {
    if (starting) return;
    setStarting(true);
    setStartError(null);
    try {
      poll.start((await request()).job_id);
    } catch (e: unknown) {
      setStartError(getErrorMessage(e));
    } finally {
      setStarting(false);
    }
  }

  async function cancel() {
    if (poll.jobId == null) return;
    try {
      await api.cancelJob(poll.jobId);
    } catch {
      // the job may have just ended; the poll shows where it got to
    }
  }

  return {
    ...poll,
    launch,
    cancel,
    starting,
    startError,
    isRunning: poll.status === "running" || poll.status === "pending",
    isDone: poll.status === "completed" || poll.status === "failed" || poll.status === "cancelled",
  };
}
