import { FitSheetContent } from "@/components/FitSheetContent";
import { QueryBuilder } from "@/components/QueryBuilder";
import { Button } from "@/components/ui/button";
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Clause, FieldDef } from "@/hooks/useQueryBuilder";
import type { ObsEntry } from "@/types/observatory";

/** The filters of Library and Audio (each passes its own fields): a side sheet, or a bottom drawer on phones. */
export function FilterSheet({
  open,
  onOpenChange,
  phone,
  registry,
  clauses,
  fieldsByKey,
  onAdd,
  onRemove,
  onUpdate,
  onClear,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  phone: boolean;
  registry: FieldDef<ObsEntry>[];
  clauses: Clause[];
  fieldsByKey: Record<string, FieldDef<ObsEntry>>;
  onAdd: (fieldKey: string) => string | null;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Clause>) => void;
  onClear: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <FitSheetContent side={phone ? "bottom" : "right"} className={phone ? "" : "w-96 max-w-full"}>
        <SheetHeader>
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>Narrow what the open folder shows.</SheetDescription>
        </SheetHeader>
        <div className="overflow-y-auto">
          <QueryBuilder
            registry={registry}
            clauses={clauses}
            fieldsByKey={fieldsByKey}
            onAdd={onAdd}
            onRemove={onRemove}
            onUpdate={onUpdate}
          />
        </div>
        {clauses.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClear}
            className="self-start"
          >
            Clear filters
          </Button>
        )}
      </FitSheetContent>
    </Sheet>
  );
}
