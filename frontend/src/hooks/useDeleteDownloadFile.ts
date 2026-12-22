import { useRef } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import { getErrorMessage } from "@/lib/api/client";
import { favoriteWarning } from "@/lib/favoriteWarning";
import type { DownloadItem } from "@/types/download";

/** A download card's "Delete file": one at a time, asking first unless `skip` (Shift). */
export function useDeleteDownloadFile(
  item: DownloadItem,
  onDeleteFile: (id: number) => void | Promise<void>,
) {
  const confirm = useConfirm();
  const deleting = useRef(false);

  const confirmAndDelete = async (skip: boolean) => {
    let warning: string | null;
    try {
      warning = await favoriteWarning(item.output_path ? [item.output_path] : []);
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not check Observatory favorites"));
      return;
    }
    const name = item.title ?? item.url;
    // Shift skips the question, but never the favorite warning.
    const confirmed =
      (skip && !warning) ||
      (await confirm({
        title: "Delete file?",
        description: warning ? `${name}. ${warning}` : name,
        confirmText: "Delete",
        destructive: true,
      }));
    if (confirmed) await onDeleteFile(item.id);
  };

  return async (skip: boolean) => {
    if (deleting.current) return;
    deleting.current = true;
    try {
      await confirmAndDelete(skip);
    } finally {
      deleting.current = false;
    }
  };
}
