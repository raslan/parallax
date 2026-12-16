import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatSize } from "@/lib/format";

/** Says the shown groups may be out of date, with the page's own measure action. */
export function StaleResultsBanner({
  message,
  action,
  onAction,
  disabled,
}: {
  message: string;
  action: string;
  onAction: () => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-x-3 gap-y-2 max-sm:flex-wrap rounded-md border border-amber-500/30 bg-amber-500/5 px-4 py-2 text-sm">
      <span className="text-amber-400">{message}</span>
      <Button
        size="sm"
        variant="outline"
        onClick={onAction}
        disabled={disabled}
        className="ml-auto shrink-0 pointer-coarse:h-11"
      >
        {action}
      </Button>
    </div>
  );
}

/**
 * Group count, what is picked and the delete button. On a phone the counts take the card's width
 * and the button sits under them, at its own size on the right.
 */
export function DuplicateSummaryBar({
  groups,
  clustering,
  selected,
  recoverable,
  deleting,
  onDelete,
}: {
  groups: number;
  clustering: boolean;
  selected: number;
  recoverable: number;
  deleting: boolean;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 max-sm:flex-wrap rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-sm max-sm:w-full">
        <span className="font-semibold tabular-nums font-mono">{groups}</span> duplicate group
        {groups !== 1 ? "s" : ""} found
        {clustering && (
          <span className="text-muted-foreground ml-2 inline-flex items-center gap-1">
            <Loader2 className="h-3 w-3 animate-spin" /> recomputing…
          </span>
        )}
        {selected > 0 && (
          <span className="text-muted-foreground ml-2">
            · <span className="font-mono font-semibold text-foreground">{selected}</span> selected
            for deletion
            {recoverable > 0 && <span> · {formatSize(recoverable)} recoverable</span>}
          </span>
        )}
      </p>
      <Button
        variant="destructive"
        size="sm"
        onClick={onDelete}
        disabled={deleting || selected === 0}
        className="ml-auto shrink-0 pointer-coarse:h-11"
      >
        {deleting ? (
          <>
            <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
            Deleting…
          </>
        ) : (
          <>
            <Trash2 className="h-3.5 w-3.5 mr-2" />
            Delete {selected > 0 ? selected : ""} Selected
          </>
        )}
      </Button>
    </div>
  );
}
