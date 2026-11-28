import { ScanStatus } from "@/components/observatory/ScanStatus";
import { useObservatoryScan } from "@/hooks/observatory/useObservatoryScan";

/** The scan line above the Library: status, Rescan, and the way to the libraries list. */
export function ScanBar() {
  const { root, scanning, progress, scan } = useObservatoryScan();
  if (!root) return null;
  return (
    <ScanStatus
      state={root}
      scanning={scanning}
      progress={progress}
      rescanPending={scan.isPending}
      onRescan={() => scan.mutate()}
    />
  );
}
