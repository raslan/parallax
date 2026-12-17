import { toast } from "sonner";
import { MaintenanceTask, type TaskRow } from "./MaintenanceTask";
import { maintenanceApi, qk } from "@/lib/api";
import { toastFailureList } from "@/lib/failureToast";
import { useConfirm } from "@/hooks/useConfirm";
import { useMaintenanceTask } from "@/hooks/useMaintenanceTask";
import { describeSelection } from "@/lib/format";
import type { DeprecatedItem, LeftoverResult } from "@/types/maintenance";

/** What features since replaced left in the data folder. */
export function DeprecationsCard() {
  const confirm = useConfirm();
  const task = useMaintenanceTask<DeprecatedItem, LeftoverResult>({
    queryKey: qk.maintenance("deprecations"),
    list: maintenanceApi.deprecations,
    keyOf: (d) => d.id,
    remove: maintenanceApi.deleteDeprecations,
    after: ({ deleted, failed }) => {
      if (deleted.length > 0) toast.success(`Deleted ${describeSelection(deleted.length, "item")}`);
      if (failed.length > 0)
        toastFailureList(
          `${describeSelection(failed.length, "item")} could not be deleted`,
          failed,
          (p) => p.split("/").pop() ?? p,
        );
    },
  });
  const rows: TaskRow[] | null =
    task.rows?.map((d) => ({
      key: d.id,
      title: d.name,
      detail: `${d.reason} ${d.path}`,
      size: d.size,
    })) ?? null;

  const onDelete = async () => {
    const ok = await confirm({
      title: "Delete these?",
      description: `${describeSelection(task.ticked.size, "deprecated item")} will be deleted from disk. Parallax no longer uses them.`,
      confirmText: "Delete",
      destructive: true,
    });
    if (ok) task.remove();
  };

  return (
    <MaintenanceTask
      title="Deprecations"
      description="Programs and caches that a newer version of Parallax replaced and no longer uses. Find lists what is still on disk; nothing is deleted until you choose and confirm."
      noun="item"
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
      emptyText="Nothing deprecated is left on this server."
    />
  );
}
