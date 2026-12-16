import { Loader2, Trash2 } from "lucide-react";
import { SelectionBar } from "@/components/SelectionBar";
import { Button } from "@/components/ui/button";

/** The Files pages' selection bar: Select all and Delete. */
export function DeleteSelectionBar({
  count,
  total,
  bytes,
  deleting,
  onSelectAll,
  onDelete,
  onClear,
}: {
  count: number;
  /** How many rows the page shows. */
  total: number;
  bytes: number;
  deleting: boolean;
  onSelectAll: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  return (
    <SelectionBar
      count={count}
      bytes={bytes}
      onClear={onClear}
      onSelectAll={onSelectAll}
      selectAllDisabled={deleting || count === total}
    >
      <Button variant="destructive" size="sm" disabled={deleting} onClick={onDelete}>
        {deleting ? (
          <>
            <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
            Deleting…
          </>
        ) : (
          <>
            <Trash2 className="h-3.5 w-3.5 mr-2" />
            Delete
          </>
        )}
      </Button>
    </SelectionBar>
  );
}
