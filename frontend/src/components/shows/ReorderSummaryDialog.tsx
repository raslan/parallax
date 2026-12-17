import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ShowReorderResult } from "@/types/shows";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What saving the order will do, with the choice to remove seasons it leaves empty. */
export function ReorderSummaryDialog({
  summary,
  busy,
  onConfirm,
  onCancel,
}: {
  summary: ShowReorderResult | null;
  busy: boolean;
  onConfirm: (removeSeasons: number[]) => void;
  onCancel: () => void;
}) {
  const [remove, setRemove] = useState<ReadonlySet<number>>(new Set());
  const flip = (season: number) =>
    setRemove((prev) => {
      const next = new Set(prev);
      if (!next.delete(season)) next.add(season);
      return next;
    });
  return (
    <Dialog open={summary != null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save this order?</DialogTitle>
        </DialogHeader>
        {summary && (
          <div className="space-y-3 text-sm">
            <p>
              {plural(summary.changed, "episode", "episodes")} get a new number or season, so their
              files, subtitles and NFO files are renamed.
            </p>
            {summary.created.length > 0 && (
              <p>
                New {summary.created.length === 1 ? "season" : "seasons"}:{" "}
                {summary.created.map((s) => `Season ${s}`).join(", ")}.
              </p>
            )}
            {summary.emptied.length > 0 && (
              <div className="space-y-1">
                <p>These seasons are left with nothing in them. Tick one to remove it.</p>
                {summary.emptied.map((s) => (
                  <label key={s} className="flex items-center gap-2 pointer-coarse:min-h-11">
                    <Checkbox checked={remove.has(s)} onCheckedChange={() => flip(s)} />
                    Remove Season {s}
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => onConfirm([...remove])} disabled={busy}>
            Save order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
