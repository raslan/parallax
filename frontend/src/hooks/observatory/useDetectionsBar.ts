import { useScanMissing } from "@/hooks/useScanMissing";
import { scopeLabel } from "@/lib/unmeasured";
import type { Scope } from "@/lib/libraryScope";
import type { ObsEntry } from "@/types/observatory";
import { useCurrentRoot } from "./useCurrentRoot";

/**
 * Props for `ScanMissingBar` when a condition reads content detections: how many of the photos in
 * view lack them, and the scoped scan that makes them. Null while no condition needs them.
 */
export function useDetectionsBar(
  needed: boolean,
  entries: ObsEntry[] | undefined,
  folder: string,
  scope: Scope,
) {
  const { root } = useCurrentRoot();
  const detect = useScanMissing("image-detections", root?.libraries, folder, scope);
  if (!needed || !entries) return null;
  return {
    count: entries.filter((e) => e.row?.missing.includes("detections")).length,
    what: "content detections",
    where: scopeLabel(scope, folder),
    running: detect.running,
    onScan: detect.scan,
  };
}
