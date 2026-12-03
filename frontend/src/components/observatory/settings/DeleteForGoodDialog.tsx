import { Loader2, Trash2 } from "lucide-react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { ObButton } from "@/components/observatory/ObButton";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ObsRemovedRoot } from "@/types/observatory";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Ask before forgetting what was kept for a removed library. It cannot be undone. */
export function DeleteForGoodDialog({
  library,
  busy = false,
  onConfirm,
  onCancel,
}: {
  library: ObsRemovedRoot;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const title = `Delete “${library.name}” for good?`;
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <FitDialogContent role="dialog" aria-label={title} onClose={onCancel}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <p className="py-1 text-sm text-muted-foreground">
          This deletes its {plural(library.favorites, "favorite", "favorites")} and{" "}
          {plural(library.names, "folder name", "folder names")}. This cannot be undone.
        </p>
        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <ObButton variant="destructive" onClick={onConfirm} disabled={busy} className="w-full">
            {busy ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 h-4 w-4" />
            )}
            Delete favorites and names
          </ObButton>
          <ObButton variant="outline" onClick={onCancel} disabled={busy} className="w-full">
            Cancel
          </ObButton>
        </DialogFooter>
      </FitDialogContent>
    </Dialog>
  );
}
