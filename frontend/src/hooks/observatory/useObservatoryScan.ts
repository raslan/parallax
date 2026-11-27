import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, observatoryApi, qk } from "@/lib/api";
import { errorCode } from "@/lib/api/client";
import { useJobPoll } from "@/hooks/useJobPoll";
import type { Job } from "@/types/job";
import { invalidateObservatory } from "./invalidateObservatory";
import { useCurrentRoot } from "./useCurrentRoot";

/** The library a scan job belongs to (its `settings` carry `root_id`), null when it does not say. */
function jobRootId(job: Job): number | null {
  try {
    const id = (JSON.parse(job.settings ?? "{}") as { root_id?: unknown }).root_id;
    return typeof id === "number" ? id : null;
  } catch {
    return null;
  }
}

/**
 * The current library and its scan: rescan, and follow the running scan.
 * A running scan is found from `scanActive` on the library list (polled every 5 s by `useRoots`),
 * so a page reload picks it up; `useJobPoll` adds the percentage while this page holds the job id.
 * Switching library lets go of the old job. When the scan ends every cached view refetches,
 * waveforms excepted. Nothing here hides or empties a view.
 */
export function useObservatoryScan() {
  const qc = useQueryClient();
  const { root, rootId } = useCurrentRoot();
  // A job that ends (even a scan too short for the root poll to see) refreshes the views.
  const job = useJobPoll({ onTerminal: () => void invalidateObservatory(qc) });
  const { start } = job;
  const scanning = root?.scanActive ?? false;

  // A scan this hook did not start (a reload, another page): find its job once for the number.
  const { jobId, resume, stop } = job;
  const followedRoot = useRef(rootId);
  useEffect(() => {
    const before = followedRoot.current;
    followedRoot.current = rootId;
    // Going from no library to the first one is not a switch; only another library lets go.
    if (before !== null && before !== rootId) stop();
  }, [rootId, stop]);

  useEffect(() => {
    if (!scanning || jobId !== null) return;
    let live = true;
    void api
      .getJobs()
      .then((jobs) => {
        if (live) resume(jobs, (j) => j.type === "observatory_scan" && jobRootId(j) === rootId);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [scanning, jobId, resume, rootId]);

  const wasScanning = useRef(false);
  useEffect(() => {
    if (wasScanning.current && !scanning) {
      void invalidateObservatory(qc);
      stop();
    }
    wasScanning.current = scanning;
  }, [scanning, qc, stop]);

  const scan = useMutation({
    // "Already running" is not a failure: answer null and let the poll show it.
    mutationFn: async () => {
      try {
        if (rootId === null) throw new Error("No library is chosen");
        return await observatoryApi.scan(rootId);
      } catch (e) {
        if (errorCode(e) === "scan_active") return null;
        throw e;
      }
    },
    onSuccess: (started) => {
      if (started) start(started.jobId);
      else toast.info("A scan is already running");
      void qc.invalidateQueries({ queryKey: qk.observatory.roots() });
    },
  });

  return {
    root,
    scanning,
    /** 0-100 while this page follows the job, else null (the scan runs without a number). */
    progress: scanning && job.status === "running" ? Math.round(job.progress) : null,
    scan,
  };
}
