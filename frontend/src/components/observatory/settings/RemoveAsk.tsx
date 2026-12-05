import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { ObButton } from "@/components/observatory/ObButton";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type KeptCounts = { favorites: number; names: number };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function keptLine(counts: KeptCounts) {
  return `Keeping: ${plural(counts.favorites, "favorite", "favorites")}, ${plural(counts.names, "folder name", "folder names")}`;
}

/**
 * The Remove ask, in the style of Parallax's leftovers modal: what goes, what can stay, two
 * actions and Cancel. Nothing happens until a button is pressed; Escape cancels.
 */
export function RemoveAsk({
  title,
  what,
  counts,
  busy = false,
  onKeep,
  onDelete,
  onCancel,
}: {
  title: string;
  /** The sentence naming what is removed ("Its file list, previews, ..."). */
  what: string;
  counts: KeptCounts;
  busy?: boolean;
  onKeep: () => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  // Which action was pressed, so the spinner shows on that one.
  const [pressed, setPressed] = useState<"keep" | "delete" | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <FitDialogContent role="dialog" aria-label={title} onClose={onCancel}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <p className="text-sm text-muted-foreground">
            Your files are never touched. {what} Your favorites and folder names can be kept.
          </p>
          <p className="rounded-md border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-400">
            {keptLine(counts)}
          </p>
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <ObButton
            onClick={() => {
              setPressed("keep");
              onKeep();
            }}
            disabled={busy}
            className="w-full justify-start"
          >
            {busy && pressed === "keep" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Remove, keep favorites and names
          </ObButton>
          <ObButton
            variant="destructive"
            onClick={() => {
              setPressed("delete");
              onDelete();
            }}
            disabled={busy}
            className="w-full justify-start"
          >
            {busy && pressed === "delete" ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 h-4 w-4" />
            )}
            Remove and delete them too
          </ObButton>
          <ObButton variant="outline" onClick={onCancel} disabled={busy} className="w-full">
            Cancel
          </ObButton>
        </DialogFooter>
      </FitDialogContent>
    </Dialog>
  );
}
