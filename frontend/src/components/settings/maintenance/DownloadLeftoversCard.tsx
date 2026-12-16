import { toast } from "sonner";
import { MaintenanceTask, type TaskRow } from "./MaintenanceTask";
import { maintenanceApi, qk } from "@/lib/api";
import { toastFailureList } from "@/lib/failureToast";
import { useConfirm } from "@/hooks/useConfirm";
import { useMaintenanceTask } from "@/hooks/useMaintenanceTask";
import { describeSelection } from "@/lib/format";
import type { LeftoverFile } from "@/types/maintenance";

const KIND_BADGE: Record<LeftoverFile["kind"], string> = {
  partial: "Unfinished",
  piece: "Unmerged part",
};

/** Unfinished download files and unmerged parts that interrupted downloads left in library folders. */
export function DownloadLeftoversCard() {
  const confirm = useConfirm();
  const task = useMaintenanceTask<
    LeftoverFile,
    { deleted: string[]; failed: { path: string; error: string }[] }
  >({
    queryKey: qk.maintenance("download-leftovers"),
    list: maintenanceApi.downloadLeftovers,
    keyOf: (f) => f.path,
    remove: maintenanceApi.deleteDownloadLeftovers,
    after: ({ deleted, failed }) => {
      if (deleted.length > 0) toast.success(`Deleted ${describeSelection(deleted.length, "file")}`);
      if (failed.length > 0)
        toastFailureList(
          `${describeSelection(failed.length, "file")} could not be deleted`,
          failed,
          (p) => p.split("/").pop() ?? p,
        );
    },
  });
  const rows: TaskRow[] | null =
    task.rows?.map((f) => ({
      key: f.path,
      title: f.name,
      detail: f.folder,
      size: f.size,
      badge: KIND_BADGE[f.kind],
    })) ?? null;

  const onDelete = async () => {
    const ok = await confirm({
      title: "Delete these files?",
      description: `${describeSelection(task.ticked.size, "download file")} will be deleted from disk. This cannot be undone.`,
      confirmText: "Delete",
      destructive: true,
    });
    if (ok) task.remove();
  };

  return (
    <MaintenanceTask
      title="Leftover download files"
      description="Downloads that failed or were cancelled can leave unfinished files and parts that were never merged in your library folders. Find lists them; nothing is deleted until you choose and confirm. A finished video with a similar name is never listed."
      noun="file"
      rows={rows}
      searched={task.searched}
      finding={task.finding}
      error={task.error}
      onFind={task.find}
      ticked={task.ticked}
      onTick={task.tick}
      onTickAll={task.tickAll}
      deleting={task.deleting}
      onDelete={() => void onDelete()}
      emptyText="No leftover download files in your libraries."
    />
  );
}
