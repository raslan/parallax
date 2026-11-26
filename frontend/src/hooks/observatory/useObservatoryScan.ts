import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, observatoryApi, qk } from "@/lib/api";
import { errorCode } from "@/lib/api/client";
import { useJobPoll } from "@/hooks/useJobPoll";
import { invalidateObservatory } from "./invalidateObservatory";
import { useObservatoryRoot } from "./useObservatoryRoot";

/**
 * The Observatory folder and its scan: choose the folder, rescan, and follow the running scan.
 * A running scan is found from `scanActive` on `GET /root` (polled every 2 s by
 * `useObservatoryRoot`), so a page reload picks it up; `useJobPoll` adds the percentage while
 * this page holds the job id. When the scan ends every cached view refetches, waveforms
 * excepted. Nothing here hides or empties a view.
 */
export function useObservatoryScan() {
  const qc = useQueryClient();
  const root = useObservatoryRoot();
  // A job that ends (even a scan too short for the root poll to see) refreshes the views.
  const job = useJobPoll({ onTerminal: () => void invalidateObservatory(qc) });
  const { start } = job;
  const scanning = root.data?.scanActive ?? false;

  // A scan this hook did not start (a reload, another page): find its job once for the number.
  const { jobId, resume, stop } = job;
  useEffect(() => {
    if (!scanning || jobId !== null) return;
    let live = true;
    void api
      .getJobs()
      .then((jobs) => {
        if (live) resume(jobs, (j) => j.type === "observatory_scan");
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [scanning, jobId, resume]);

  const wasScanning = useRef(false);
  useEffect(() => {
    if (wasScanning.current && !scanning) {
      void invalidateObservatory(qc);
      stop();
    }
    wasScanning.current = scanning;
  }, [scanning, qc, stop]);

  const setRoot = useMutation({
    mutationFn: ({ path, confirm }: { path: string; confirm?: boolean }) =>
      observatoryApi.setRoot(path, confirm),
    // The dialog shows the error inline (and the confirm step for `needs_confirm`).
    meta: { skipErrorToast: true },
    onSuccess: ({ jobId, ...state }) => {
      qc.setQueryData(qk.observatory.root(), state);
      if (jobId !== null) start(jobId);
      void invalidateObservatory(qc);
    },
  });

  const scan = useMutation({
    // "Already running" is not a failure: answer null and let the poll show it.
    mutationFn: async () => {
      try {
        return await observatoryApi.scan();
      } catch (e) {
        if (errorCode(e) === "scan_active") return null;
        throw e;
      }
    },
    onSuccess: (started) => {
      if (started) start(started.jobId);
      else toast.info("A scan is already running");
      void qc.invalidateQueries({ queryKey: qk.observatory.root() });
    },
  });

  return {
    root,
    scanning,
    /** 0-100 while this page follows the job, else null (the scan runs without a number). */
    progress: scanning && job.status === "running" ? Math.round(job.progress) : null,
    setRoot,
    scan,
  };
}
