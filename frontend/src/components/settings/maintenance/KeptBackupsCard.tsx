import { toast } from "sonner";
import { MaintenanceTask, type TaskRow } from "./MaintenanceTask";
import { maintenanceApi, qk } from "@/lib/api";
import { useConfirm } from "@/hooks/useConfirm";
import { useMaintenanceTask } from "@/hooks/useMaintenanceTask";
import { describeSelection, formatSize } from "@/lib/format";
import type { OrphanBackup, OrphanDeleteResult } from "@/types/maintenance";

/** Backups kept from a library that was removed, when no library of their type covers them now. */
export function KeptBackupsCard() {
  const confirm = useConfirm();
  const task = useMaintenanceTask<OrphanBackup, OrphanDeleteResult>({
    queryKey: qk.maintenance("orphan-backups"),
    list: maintenanceApi.orphanBackups,
    keyOf: (b) => String(b.id),
    remove: (keys) => maintenanceApi.deleteOrphanBackups(keys.map(Number)),
    after: ({ deleted, freed_bytes, refused }) => {
      if (deleted > 0)
        toast.success(
          `Deleted ${describeSelection(deleted, "backup")}${freed_bytes > 0 ? `, freed ${formatSize(freed_bytes)}` : ""}`,
        );
      if (refused.length > 0)
        toast.error(`${describeSelection(refused.length, "backup")} kept`, {
          description: "A library covers their folder again, so they were not deleted.",
        });
    },
  });
  const rows: TaskRow[] | null =
    task.rows?.map((b) => ({
      key: String(b.id),
      title: b.name,
      detail: b.original_path,
      size: b.size,
      badge: b.missing ? "File missing" : undefined,
    })) ?? null;
  const missing = task.rows?.filter((b) => b.missing).length ?? 0;

  const onDelete = async () => {
    const ok = await confirm({
      title: "Delete these backups?",
      description: `${describeSelection(task.ticked.size, "backup")} and their records will be deleted. The originals cannot be restored afterwards.`,
      confirmText: "Delete",
      destructive: true,
    });
    if (ok) task.remove();
  };

  return (
    <MaintenanceTask
      title="Kept backups of removed libraries"
      description="Removing a library with its backups kept leaves them on disk, so adding the folder again can restore them. If it never comes back, clear them here. Nothing is deleted until you choose and confirm."
      noun="backup"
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
      emptyText="Every kept backup belongs to a folder that is still a library."
    >
      {missing > 0 && (
        <p className="text-xs text-muted-foreground">
          {describeSelection(missing, "backup file")} could not be found on disk. A drive may only
          be unplugged, so these are never cleared by themselves; tick them to clear the record.
        </p>
      )}
    </MaintenanceTask>
  );
}
