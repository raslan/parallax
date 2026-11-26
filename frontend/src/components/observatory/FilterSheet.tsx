import { QueryBuilder } from "@/components/QueryBuilder";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { Clause, FieldDef } from "@/hooks/useQueryBuilder";
import { observatoryFields } from "@/lib/observatoryFields";
import type { ObsEntry } from "@/types/observatory";

/** The Library's filters: a side sheet, or a bottom drawer on phones. */
export function FilterSheet({
  open,
  onOpenChange,
  phone,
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
  clauses: Clause[];
  fieldsByKey: Record<string, FieldDef<ObsEntry>>;
  onAdd: (fieldKey: string) => string | null;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Clause>) => void;
  onClear: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={phone ? "bottom" : "right"} className={phone ? "" : "w-96 max-w-full"}>
        <SheetHeader>
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>Narrow what the open folder shows.</SheetDescription>
        </SheetHeader>
        <div className="overflow-y-auto">
          <QueryBuilder
            registry={observatoryFields}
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
      </SheetContent>
    </Sheet>
  );
}
