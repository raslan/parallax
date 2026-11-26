import { useState } from "react";
import { RootPicker } from "@/components/observatory/RootPicker";
import { ScanStatus } from "@/components/observatory/ScanStatus";
import { useObservatoryScan } from "@/hooks/observatory/useObservatoryScan";

/** The scan line above the Library: status, Rescan, and the folder picker for "choose again". */
export function ScanBar() {
  const [open, setOpen] = useState(false);
  const { root, scanning, progress, setRoot, scan } = useObservatoryScan();
  if (!root.data?.root) return null;
  return (
    <>
      <ScanStatus
        state={root.data}
        scanning={scanning}
        progress={progress}
        rescanPending={scan.isPending}
        onRescan={() => scan.mutate()}
        onChooseFolder={() => setOpen(true)}
      />
      <RootPicker
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setRoot.reset();
        }}
        current={root.data.root}
        pending={setRoot.isPending}
        error={setRoot.error}
        onSubmit={(path, confirm) =>
          setRoot.mutate({ path, confirm }, { onSuccess: () => setOpen(false) })
        }
      />
    </>
  );
}
