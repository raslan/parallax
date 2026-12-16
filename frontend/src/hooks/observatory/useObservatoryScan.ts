import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { qk } from "@/lib/api";
import { scanFolderLibraries } from "@/lib/folderScan";
import { getErrorMessage } from "@/lib/api/client";
import { invalidateObservatory } from "./invalidateObservatory";
import { useCurrentRoot } from "./useCurrentRoot";

/**
 * The current library and its scan: refresh runs the same listing scan Settings → Libraries does,
 * and a running one is found from `scanActive` on the library list (polled while any job runs).
 * When it ends every view reads again. Nothing here hides or empties a view.
 */
export function useObservatoryScan() {
  const qc = useQueryClient();
  const { root } = useCurrentRoot();
  const scanning = root?.scanActive ?? false;

  const wasScanning = useRef(false);
  useEffect(() => {
    if (wasScanning.current && !scanning) void invalidateObservatory(qc);
    wasScanning.current = scanning;
  }, [scanning, qc]);

  const scan = useMutation({
    mutationFn: async () => {
      if (root === null) throw new Error("No library is chosen");
      const results = await scanFolderLibraries(root.libraries);
      // A scan that is already running (409) is not a failure: the poll shows it.
      const failed = results.find(
        (r) => r.status === "rejected" && !String(r.reason).includes("409"),
      );
      if (failed?.status === "rejected") throw failed.reason;
    },
    meta: { skipErrorToast: true },
    onError: (e) => toast.error(getErrorMessage(e, "Could not start the scan")),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.jobs() }),
  });

  return {
    root,
    scanning,
    /** The scans run without a number. */
    progress: null as number | null,
    scan,
  };
}
