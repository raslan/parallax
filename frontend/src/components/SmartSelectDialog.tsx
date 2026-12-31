import { useMemo } from "react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { QueryBuilder } from "@/components/QueryBuilder";
import { SmartSelect, type SmartSelectOption } from "@/components/SmartSelect";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useQueryBuilder, type FieldDef } from "@/hooks/useQueryBuilder";
import { formatSize } from "@/lib/format";

/**
 * Selecting many files at once among the files shown: the page's shortcuts, or conditions built
 * with the same builder as View & Filter.
 */
export function SmartSelectDialog<T extends { id: number; size: number }>({
  open,
  onOpenChange,
  options,
  rows,
  registry,
  estimate,
  hasSelection,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: SmartSelectOption[];
  /** The files a condition may select: those shown that can be selected. */
  rows: T[];
  registry: FieldDef<T>[];
  /** A file's size after the page's action. */
  estimate?: (row: T) => number;
  hasSelection: boolean;
  onSelect: (ids: number[], add: boolean) => void;
}) {
  // The rows may not hold what is loaded on demand, and "nothing found" would then match them all.
  const fields = useMemo(() => registry.filter((f) => !f.needs), [registry]);
  const { clauses, fieldsByKey, addClause, removeClause, updateClause, evaluate } =
    useQueryBuilder(fields);
  const matches = useMemo(
    () => (clauses.length > 0 ? rows.filter((r) => evaluate(r)) : []),
    [clauses, rows, evaluate],
  );
  const sum = (size: (r: T) => number) => matches.reduce((total, r) => total + size(r), 0);
  const take = (add: boolean) => {
    onSelect(
      matches.map((r) => r.id),
      add,
    );
    onOpenChange(false);
  };
  const shortcuts = options.map((o) => ({
    ...o,
    onSelect: () => {
      o.onSelect();
      onOpenChange(false);
    },
  }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FitDialogContent onClose={() => onOpenChange(false)} className="max-w-xl">
        <div className="space-y-5">
          <DialogHeader className="mb-5">
            <DialogTitle>Smart select</DialogTitle>
            <p className="text-sm text-muted-foreground">Chooses among the files shown.</p>
          </DialogHeader>
          <SmartSelect options={shortcuts} wrap />
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">Or select the files that match</p>
            <QueryBuilder
              registry={fields}
              clauses={clauses}
              fieldsByKey={fieldsByKey}
              onAdd={addClause}
              onRemove={removeClause}
              onUpdate={updateClause}
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
            <p role="status" className="mr-auto text-sm tabular-nums text-muted-foreground">
              {clauses.length > 0 &&
                (matches.length === 0
                  ? "No file matches"
                  : `${formatSize(sum((r) => r.size))}${
                      estimate ? ` → ${formatSize(sum(estimate))}` : ""
                    }`)}
            </p>
            {hasSelection && (
              <Button
                variant="outline"
                size="sm"
                disabled={matches.length === 0}
                onClick={() => take(true)}
                className="pointer-coarse:h-11"
              >
                Add to selection
              </Button>
            )}
            <Button
              size="sm"
              disabled={matches.length === 0}
              onClick={() => take(false)}
              className="pointer-coarse:h-11"
            >
              Select {matches.length > 0 ? matches.length.toLocaleString() : ""}
            </Button>
          </div>
        </div>
      </FitDialogContent>
    </Dialog>
  );
}
