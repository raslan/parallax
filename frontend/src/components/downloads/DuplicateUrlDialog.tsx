import { AlertTriangle } from "lucide-react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Dialog, DialogTitle } from "@/components/ui/dialog";

/**
 * Asked before queueing a URL that is already in the list. Closing it any other way than
 * "Download anyway" queues nothing. Open while `urls` is not empty. Props-in/callbacks-out.
 */
export function DuplicateUrlDialog({
  urls,
  onConfirm,
  onCancel,
}: {
  urls: string[];
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open={urls.length > 0} onOpenChange={(open) => !open && onCancel()}>
      <FitDialogContent className="max-w-md space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <DialogTitle className="text-sm text-foreground">Already in queue</DialogTitle>
            <p className="text-xs text-muted-foreground mt-1">
              {urls.length === 1
                ? "This URL was already submitted:"
                : `${urls.length} URLs were already submitted:`}
            </p>
          </div>
        </div>
        <ul className="space-y-1 max-h-40 overflow-y-auto">
          {urls.map((u) => (
            <li
              key={u}
              className="text-xs font-mono text-muted-foreground/70 px-1 wrap-anywhere md:truncate"
            >
              {u}
            </li>
          ))}
        </ul>
        <div className="flex gap-2 justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 text-xs border border-border rounded hover:bg-accent transition-colors pointer-coarse:min-h-11"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-3 py-1.5 text-xs bg-amber-500 text-black font-medium rounded hover:bg-amber-400 transition-colors pointer-coarse:min-h-11"
          >
            Download anyway
          </button>
        </div>
      </FitDialogContent>
    </Dialog>
  );
}
