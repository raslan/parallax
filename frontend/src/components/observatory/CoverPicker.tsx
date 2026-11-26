import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";

/** How many choices mount at once; a folder can hold thousands. */
const PAGE = 200;

/** Pick a folder's cover from its own photos and videos, or "Auto" for the automatic one. */
export function CoverPicker({
  open,
  onOpenChange,
  entries,
  cover,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: ObsEntry[];
  /** relPath of the chosen cover, null while it is automatic. */
  cover: string | null;
  onChoose: (relPath: string | null) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  const choices = entries.filter((e) => e.kind !== "audio" && !e.missing);
  const choose = (relPath: string | null) => {
    onChoose(relPath);
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent role="dialog" aria-label="Choose cover" className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Choose cover</DialogTitle>
        </DialogHeader>
        {choices.length === 0 ? (
          <p className="text-sm text-muted-foreground">There are no photos or videos here.</p>
        ) : (
          <div className="grid max-h-[60vh] grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2 overflow-y-auto p-0.5">
            {choices.slice(0, shown).map((e) => {
              const src = thumbnailUrl(e.relPath, "tile");
              return (
                <button
                  key={e.relPath}
                  type="button"
                  aria-label={e.name}
                  aria-pressed={cover === e.relPath}
                  onClick={() => choose(e.relPath)}
                  style={{ background: tintFor(e.relPath) }}
                  className={cn(
                    "aspect-4/3 overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    cover === e.relPath && "ring-2 ring-primary",
                  )}
                >
                  {src && (
                    <img src={src} alt="" loading="lazy" className="size-full object-cover" />
                  )}
                </button>
              );
            })}
            {choices.length > shown && (
              <Button
                type="button"
                variant="outline"
                className="col-span-full"
                onClick={() => setShown((n) => n + PAGE)}
              >
                Show more ({choices.length - shown} left)
              </Button>
            )}
          </div>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => choose(null)}>
            Auto
          </Button>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
