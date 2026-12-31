import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { ActionRow } from "@/components/ActionRow";
import { SmartSelectDialog } from "@/components/SmartSelectDialog";
import { Button } from "@/components/ui/button";
import type { FieldDef } from "@/hooks/useQueryBuilder";
import type { useListSelection } from "@/hooks/useSelection";
import type { useSelectMode } from "@/hooks/useSelectMode";
import { sumSizeOf } from "@/lib/format";

/** The Files pages' selection and their one action, Delete. */
export function DeleteActionRow<T extends { id: number; size: number }>({
  noun,
  items,
  busy,
  selection,
  mode,
  deleting,
  onDelete,
  registry,
}: {
  noun: "file" | "image";
  /** The rows the page shows. */
  items: T[];
  busy: ReadonlySet<number>;
  selection: Pick<ReturnType<typeof useListSelection<T>>, "selected" | "selectNone" | "orderedIds">;
  mode: ReturnType<typeof useSelectMode>;
  deleting: boolean;
  onDelete: (picked: ReadonlySet<number>) => Promise<boolean>;
  /** The fields Smart select offers. */
  registry: FieldDef<T>[];
}) {
  const { selected, selectNone, orderedIds } = selection;
  const [smartOpen, setSmartOpen] = useState(false);
  const free = items.filter((f) => !busy.has(f.id));
  const count = selected.size;

  const handleDelete = async () => {
    if (await onDelete(selected)) mode.stop();
  };

  return (
    <>
      <ActionRow
        count={count}
        bytes={sumSizeOf(items, selected)}
        selecting={mode.selecting}
        onStart={mode.start}
        onStop={mode.stop}
        onAll={() => mode.pick(orderedIds)}
        onNone={selectNone}
        onInvert={() => mode.pick(orderedIds.filter((id) => !selected.has(id)))}
        allDisabled={deleting || free.length === 0 || count === free.length}
        onSmart={() => setSmartOpen(true)}
        stripWhileSelecting
      >
        <Button
          variant="destructive"
          size="sm"
          disabled={deleting || count === 0}
          onClick={() => void handleDelete()}
          className="pointer-coarse:h-11"
        >
          {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
          {deleting
            ? "Deleting…"
            : count === 0
              ? "Delete"
              : `Delete ${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`}
        </Button>
      </ActionRow>
      <SmartSelectDialog
        open={smartOpen}
        onOpenChange={setSmartOpen}
        options={[]}
        rows={free}
        registry={registry}
        hasSelection={count > 0}
        onSelect={(ids, add) => mode.pick(add ? [...selected, ...ids] : ids)}
      />
    </>
  );
}
